import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve, extname } from 'node:path';
import { randomBytes, randomUUID, scrypt as scryptCb, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { openDatabase } from './db.mjs';
import { seed } from './seed.mjs';

const scrypt = promisify(scryptCb);
export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  return salt + ':' + (await scrypt(password, salt, 64)).toString('hex');
}
async function verify(password, hash) {
  const [salt, key] = hash.split(':');
  const supplied = await scrypt(password, salt, 64);
  return timingSafeEqual(Buffer.from(key, 'hex'), supplied);
}
const demo = process.env.DEMO_MODE === 'true' || (process.env.NODE_ENV !== 'production' && process.env.DEMO_MODE !== 'false');
const db = await openDatabase();
const q = db.query;
await seed(db, hashPassword, demo);
const dummyHash = await hashPassword(randomBytes(32).toString('hex'));
const publicPath = fileURLToPath(new URL('./public/', import.meta.url));
const now = () => new Date().toISOString();
const digest = value => createHash('sha256').update(value).digest('hex');
class ApiError extends Error { constructor(status, message) { super(message); this.status = status; } }
const assert = (test, message, status=400) => { if (!test) throw new ApiError(status,message); };
const text = (value, label, max=2000, optional=false) => { assert(typeof value==='string', `${label} is required.`); const v=value.trim(); assert((optional || v.length>0) && v.length<=max,`${label} must be ${optional?'0':'1'}-${max} characters.`); return v; };
const number = (value, label, min=0, max=100) => { const v=Number(value); assert(value!=='' && value!==null && Number.isFinite(v) && v>=min && v<=max,`${label} must be between ${min} and ${max}.`);return v; };
const date = (v,label) => { assert(typeof v==='string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0,10)===v,`Enter a valid ${label}.`);return v; };
const password = v => { assert(typeof v==='string' && v.length>=12 && v.length<=128,'Use a password of 12-128 characters.');return v; };
const username = v => { const s=text(v,'Login email',120).toLowerCase();assert(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s),'Enter a valid login email.');return s; };
const teacher = u => assert(u.role==='teacher','Teacher access required.',403);
const visibleTarget = (item, sid) => item.target==='all' || item.target===sid;
const requireStudent = async id => { assert((await q('SELECT id FROM students WHERE id=?',[id])).length,'Student not found.',404);return id; };
const requireTarget = async id => id==='all'?'all':requireStudent(text(id,'Student'));
const find = async (table,id) => { const row=(await q(`SELECT * FROM ${table} WHERE id=?`,[id]))[0];assert(row,'Record not found.',404);return row; };
const safeUser = u => ({id:u.id,name:u.name,username:u.username,role:u.role,student_id:u.student_id,must_change:!!u.must_change});
function send(res,status,data,headers={}) {res.writeHead(status,{'Content-Type':'application/json; charset=utf-8',...headers});res.end(JSON.stringify(data));}
async function readBody(req) {let data='';for await(const chunk of req){data+=chunk;assert(Buffer.byteLength(data)<=65536,'Request too large.',413);}try{return JSON.parse(data||'{}');}catch{throw new ApiError(400,'Invalid JSON.');}}
async function auth(req) {
  const token=req.headers.cookie?.split(';').map(x=>x.trim()).find(x=>x.startsWith('rahi_session='))?.slice(13);
  if(!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  return (await q('SELECT users.*, sessions.csrf, sessions.id AS session_id FROM sessions JOIN users ON users.id=sessions.user_id WHERE sessions.id=? AND sessions.expires>?',[digest(token),now()]))[0] || null;
}
function cookie(value,maxAge,req) {return `rahi_session=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${process.env.NODE_ENV==='production'?'; Secure':''}`;}
async function login(req,res,b) {
  const email=username(b.username);
  assert(typeof b.password==='string' && b.password.length<=128,'Invalid email or password.',401);
  // Trust no forwarded IP supplied by a client. Username and socket IP limits are both persisted.
  const keys=[digest('user:'+email),digest('ip:'+req.socket.remoteAddress)];
  for(const key of keys){const row=(await q('SELECT * FROM login_failures WHERE key=?',[key]))[0];assert(!row || row.reset_at<=now() || row.count<(key===keys[0]?10:50),'Too many attempts. Try again in 15 minutes.',429);}
  const user=(await q('SELECT * FROM users WHERE username=?',[email]))[0];
  const valid=await verify(b.password,user?.password_hash||dummyHash);
  if(!user || !valid){
    for(const key of keys) await q('INSERT INTO login_failures VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN login_failures.reset_at<? THEN 1 ELSE login_failures.count+1 END, reset_at=CASE WHEN login_failures.reset_at<? THEN excluded.reset_at ELSE login_failures.reset_at END',[key,new Date(Date.now()+900000).toISOString(),now(),now()]);
    throw new ApiError(401,'Invalid email or password.');
  }
  await q('DELETE FROM login_failures WHERE key=?',[keys[0]]);
  await q('DELETE FROM sessions WHERE expires<=?',[now()]);
  const token=randomBytes(32).toString('hex'), csrf=randomBytes(24).toString('hex');
  await q('INSERT INTO sessions VALUES(?,?,?,?)',[digest(token),user.id,csrf,new Date(Date.now()+8*3600000).toISOString()]);
  send(res,200,{user:safeUser(user),csrf,demo},{'Set-Cookie':cookie(token,28800,req)});
}
async function dataFor(u) {
  const result={};
  for(const table of ['students','progress','attendance','homework','submissions','tests','scores','remarks','practice','attempts']) result[table]=await q(`SELECT * FROM ${table}`);
  if(u.role!=='teacher') {
    const sid=u.student_id;
    for(const table of ['students','progress','attendance','submissions','scores','remarks','attempts']) result[table]=result[table].filter(x=>(table==='students'?x.id:x.student_id)===sid);
    for(const table of ['homework','tests','practice']) result[table]=result[table].filter(x=>visibleTarget(x,sid));
    const hwIds=new Set(result.homework.map(x=>x.id)),testIds=new Set(result.tests.map(x=>x.id)),pIds=new Set(result.practice.map(x=>x.id));
    result.submissions=result.submissions.filter(x=>hwIds.has(x.homework_id));
    result.scores=result.scores.filter(x=>testIds.has(x.test_id));
    result.attempts=result.attempts.filter(x=>pIds.has(x.practice_id));
    result.practice=result.practice.map(x=>{const a=result.attempts.find(a=>a.practice_id===x.id);const {answer,explanation,...rest}=x;return a?{...rest,answer,explanation}:rest;});
    // Parents do not need student contact information.
    result.students=result.students.map(({phone,...s})=>({...s,phone:u.role==='parent'?phone:''}));
  } else result.accounts=await q('SELECT id,username,name,role,student_id,must_change FROM users WHERE role<>?',['teacher']);
  result.students=result.students.map(x=>({...x,subjects:JSON.parse(x.subjects)}));
  result.practice=result.practice.map(x=>({...x,options:JSON.parse(x.options)}));
  return result;
}
async function mutate(u,path,b) {
  if(path==='/api/password') {
    assert(await verify(text(b.current,'Current password',128),u.password_hash),'Current password is incorrect.',400);
    await q('UPDATE users SET password_hash=?,must_change=0 WHERE id=?',[await hashPassword(password(b.password)),u.id]);
    await q('DELETE FROM sessions WHERE user_id=? AND id<>?',[u.id,u.session_id]);return {message:'Password changed. Other sessions have been signed out.'};
  }
  assert(!u.must_change,'Change your temporary password first.',403);
  if(path==='/api/submissions' && u.role==='student') {
    const h=await find('homework',text(b.homework_id,'Homework'));
    assert(visibleTarget(h,u.student_id),'You cannot access this homework.',403);
    const existing=(await q('SELECT * FROM submissions WHERE homework_id=? AND student_id=?',[h.id,u.student_id]))[0];
    assert(!existing || existing.status!=='reviewed','This submission has already been reviewed.',409);
    await q('INSERT INTO submissions VALUES(?,?,?,?,?,?,?) ON CONFLICT(homework_id,student_id) DO UPDATE SET answer=excluded.answer,status=excluded.status,submitted_at=excluded.submitted_at',[randomUUID(),h.id,u.student_id,text(b.answer,'Your work',6000),'submitted','',now()]);return {message:'Homework submitted to your teacher.'};
  }
  if(path==='/api/attempts' && u.role==='student') {
    const p=await find('practice',text(b.practice_id,'Question'));
    assert(visibleTarget(p,u.student_id),'You cannot access this question.',403);
    assert(!(await q('SELECT id FROM attempts WHERE practice_id=? AND student_id=?',[p.id,u.student_id])).length,'You have already answered this question. Review the explanation.',409);
    const selected=number(b.selected,'Answer',0,3);assert(Number.isInteger(selected),'Choose one answer.');
    await q('INSERT INTO attempts VALUES(?,?,?,?,?,?)',[randomUUID(),p.id,u.student_id,selected,selected===p.answer?1:0,now()]);return {message:selected===p.answer?'Correct! Great work.':'Answer saved. Read the explanation to learn more.'};
  }
  teacher(u);
  if(path==='/api/students') {
    const id=b.id?await requireStudent(b.id):randomUUID();
    const subjects=b.subjects;assert(Array.isArray(subjects) && subjects.length>0 && subjects.length<=8,'Choose at least one subject.');
    const values=[text(b.name,'Student name',100),text(b.grade,'Class',30),text(b.batch,'Batch',50),text(b.parent_name,'Parent name',100),text(b.phone||'','Phone',30,true),JSON.stringify([...new Set(subjects.map(s=>text(s,'Subject',50)))] )];
    if(b.id) {
      await q('UPDATE students SET name=?,grade=?,batch=?,parent_name=?,phone=?,subjects=? WHERE id=?',[...values,id]);
      await q(`DELETE FROM progress WHERE student_id=? AND subject NOT IN (${subjects.map(()=>'?').join(',')})`,[id,...subjects]);
    }
    else {
      const se=username(b.student_email),pe=username(b.parent_email);assert(se!==pe,'Student and parent must have different emails.');
      assert(!(await q('SELECT id FROM users WHERE username IN (?,?)',[se,pe])).length,'An account already uses one of these emails.',409);
      const sh=await hashPassword(password(b.student_password)),ph=await hashPassword(password(b.parent_password));
      await q('INSERT INTO students VALUES(?,?,?,?,?,?,?,?,?)',[id,...values,new Date().toISOString().slice(0,10),'#e7eee8']);
      await q('INSERT INTO users VALUES(?,?,?,?,?,?,?)',[randomUUID(),se,values[0],'student',id,sh,1]);
      await q('INSERT INTO users VALUES(?,?,?,?,?,?,?)',[randomUUID(),pe,values[3],'parent',id,ph,1]);
    }
    await q('UPDATE users SET name=? WHERE student_id=? AND role=?',[values[0],id,'student']);
    await q('UPDATE users SET name=? WHERE student_id=? AND role=?',[values[3],id,'parent']);
    return {message:b.id?'Student updated.':'Student and parent accounts created.',id};
  }
  if(path==='/api/accounts/reset') {
    const account=await find('users',text(b.id,'Account'));assert(account.role!=='teacher','Use your account settings to change your password.',403);
    await q('UPDATE users SET password_hash=?,must_change=1 WHERE id=?',[await hashPassword(password(b.password)),account.id]);
    await q('DELETE FROM sessions WHERE user_id=?',[account.id]);return {message:'Temporary password set. Existing sessions signed out.'};
  }
  if(path==='/api/progress') {
    const sid=await requireStudent(text(b.student_id,'Student')),subject=text(b.subject,'Subject',50);
    const student=await find('students',sid);assert(JSON.parse(student.subjects).includes(subject),'Subject is not assigned to this student.');
    await q('INSERT INTO progress VALUES(?,?,?,?,?,?) ON CONFLICT(student_id,subject) DO UPDATE SET score=excluded.score,goal=excluded.goal,updated=excluded.updated',[randomUUID(),sid,subject,number(b.score,'Progress'),number(b.goal,'Goal'),now()]);return {message:'Progress updated.'};
  }
  if(path==='/api/attendance') {
    const sid=await requireStudent(text(b.student_id,'Student'));assert(['present','absent','late'].includes(b.status),'Choose an attendance status.');
    await q('INSERT INTO attendance VALUES(?,?,?,?) ON CONFLICT(student_id,date) DO UPDATE SET status=excluded.status',[randomUUID(),sid,date(b.date,'date'),b.status]);return {message:'Attendance saved.'};
  }
  if(path==='/api/submissions') {
    const s=await find('submissions',text(b.id,'Submission'));assert(['reviewed','submitted'].includes(b.status),'Choose a review status.');
    await q('UPDATE submissions SET status=?,feedback=? WHERE id=?',[b.status,text(b.feedback||'','Feedback',2000,true),s.id]);return {message:'Review saved.'};
  }
  if(path==='/api/scores') {
    const test=await find('tests',text(b.test_id,'Test')),sid=await requireStudent(text(b.student_id,'Student'));assert(visibleTarget(test,sid),'This test is not assigned to this student.');
    await q('INSERT INTO scores VALUES(?,?,?,?,?) ON CONFLICT(test_id,student_id) DO UPDATE SET score=excluded.score,feedback=excluded.feedback',[randomUUID(),test.id,sid,number(b.score,'Marks',0,test.max_marks),text(b.feedback||'','Feedback',2000,true)]);return {message:'Result published.'};
  }
  if(['/api/homework','/api/tests','/api/practice','/api/remarks'].includes(path)) {
    const table=path.slice(5),id=b.id?(await find(table,text(b.id,'Record'))).id:randomUUID();
    let columns,values;
    if(table==='remarks') {columns=['student_id','body','category','created_at'];assert(['Progress','Achievement','Needs attention','General'].includes(b.category),'Choose a category.');values=[await requireStudent(b.student_id),text(b.body,'Remark'),b.category,now()];}
    else {
      const common=[text(b.title,'Title',150),text(b.subject,'Subject',50)];
      const target=await requireTarget(b.target);
      if(table==='homework'){
        if(b.id){const submissions=await q('SELECT student_id FROM submissions WHERE homework_id=?',[id]);assert(submissions.every(s=>target==='all'||s.student_id===target),'Cannot exclude a student who has already submitted work.');}
        columns=['title','subject','instructions','due','target','created_at'];values=[...common,text(b.instructions,'Instructions',6000),date(b.due,'due date'),target,now()];
      }
      if(table==='tests'){
        columns=['title','subject','date','max_marks','syllabus','target'];const max=number(b.max_marks,'Maximum marks',1,1000);
        if(b.id){const scores=await q('SELECT score,student_id FROM scores WHERE test_id=?',[id]);assert(scores.every(s=>s.score<=max),'Maximum marks cannot be below an existing result.');assert(scores.every(s=>target==='all'||s.student_id===target),'Cannot exclude a student who already has a result.');}
        values=[...common,date(b.date,'test date'),max,text(b.syllabus,'Syllabus',3000),target];
      }
      if(table==='practice'){
        assert(Array.isArray(b.options) && b.options.length===4,'Provide four answer options.');const answer=number(b.answer,'Correct answer',0,3);assert(Number.isInteger(answer),'Choose a correct answer.');
        if(b.id)assert(!(await q('SELECT id FROM attempts WHERE practice_id=?',[id])).length,'This question already has attempts. Create a new question to preserve results.',409);
        columns=['title','subject','prompt','options','answer','explanation','target'];values=[...common,text(b.prompt,'Question'),JSON.stringify(b.options.map(x=>text(x,'Option',500))),answer,text(b.explanation,'Explanation',3000),target];
      }
    }
    if(b.id)await q(`UPDATE ${table} SET ${columns.map(c=>c+'=?').join(',')} WHERE id=?`,[...values,id]);
    else await q(`INSERT INTO ${table}(id,${columns.join(',')}) VALUES(${Array(values.length+1).fill('?').join(',')})`,[id,...values]);
    return {message:b.id?'Changes saved.':'Published successfully.',id};
  }
  throw new ApiError(404,'Endpoint not found.');
}
async function api(req,res,url) {
  const path=url.pathname;
  if(req.method!=='GET'){
    const origin=req.headers.origin;
    assert(!origin || new URL(origin).host===req.headers.host,'Request origin is not allowed.',403);
    assert(req.headers['content-type']?.startsWith('application/json'),'Use application/json.',415);
  }
  if(path==='/api/health' && req.method==='GET')return send(res,200,{ok:true});
  if(path==='/api/login' && req.method==='POST')return login(req,res,await readBody(req));
  const u=await auth(req);
  if(path==='/api/me' && req.method==='GET')return send(res,200,{user:u?safeUser(u):null,csrf:u?.csrf||null,demo});
  assert(u,'Please sign in to continue.',401);
  if(req.method!=='GET')assert(req.headers['x-csrf-token']===u.csrf,'Session verification failed. Refresh and try again.',403);
  if(path==='/api/logout' && req.method==='POST'){await q('DELETE FROM sessions WHERE id=?',[u.session_id]);return send(res,200,{message:'Signed out.'},{'Set-Cookie':cookie('',0,req)});}
  if(path==='/api/data' && req.method==='GET'){assert(!u.must_change,'Change your temporary password first.',403);return send(res,200,await dataFor(u));}
  if(path==='/api/export' && req.method==='GET'){
    assert(!u.must_change,'Change your temporary password first.',403);const d=await dataFor(u);
    const rows=[['Student','Class','Batch','Subject','Progress (%)','Goal (%)']];
    for(const s of d.students) for(const p of d.progress.filter(x=>x.student_id===s.id))rows.push([s.name,s.grade,s.batch,p.subject,p.score,p.goal]);
    const esc=x=>'"'+String(x).replace(/^[=+@\-\t\r]/,"'$&").replaceAll('"','""')+'"';
    res.writeHead(200,{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="rahi-progress.csv"'});return res.end(rows.map(r=>r.map(esc).join(',')).join('\r\n'));
  }
  if(req.method==='DELETE'){
    teacher(u);const match=path.match(/^\/api\/(students|homework|tests|remarks|practice)\/([^/]+)$/);assert(match,'Endpoint not found.',404);
    await find(match[1],match[2]);await q(`DELETE FROM ${match[1]} WHERE id=?`,[match[2]]);
    if(match[1]==='students')for(const t of ['homework','tests','practice'])await q(`DELETE FROM ${t} WHERE target=?`,[match[2]]);
    return send(res,200,{message:'Record deleted.'});
  }
  if(req.method==='POST'){
    const body=await readBody(req);await q('BEGIN');
    try{const r=await mutate(u,path,body);await q('COMMIT');return send(res,200,r);}catch(e){await q('ROLLBACK');throw e;}
  }
  throw new ApiError(404,'Endpoint not found.');
}
let queue=Promise.resolve();
const server=http.createServer(async(req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Frame-Options','DENY');res.setHeader('Referrer-Policy','same-origin');
  res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
  if(process.env.NODE_ENV==='production')res.setHeader('Strict-Transport-Security','max-age=31536000; includeSubDomains');
  try{
    const url=new URL(req.url,'http://localhost');
    if(url.pathname.startsWith('/api/')){
      res.setHeader('Cache-Control','no-store');
      const run=queue.then(()=>api(req,res,url));queue=run.catch(()=>{});await run;
    }else{
      assert(req.method==='GET'||req.method==='HEAD','Method not allowed.',405);
      const requested=url.pathname==='/'?'index.html':decodeURIComponent(url.pathname).slice(1);
      const path=resolve(publicPath,requested);assert(path.startsWith(publicPath) && !requested.startsWith('.'),'Not found.',404);
      let content;try{content=await readFile(path);}catch{throw new ApiError(404,'Not found.');}
      const type={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.svg':'image/svg+xml'}[extname(path)]||'application/octet-stream';
      res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-cache'});res.end(req.method==='HEAD'?undefined:content);
    }
  }catch(e){if(!res.headersSent){if(!e.status)console.error('Request failed:',e.message);send(res,e.status||500,{error:e.status?e.message:'Something went wrong. Please try again.'});}else res.end();}
});
const host=process.env.HOST||(process.env.NODE_ENV==='production'?'0.0.0.0':'127.0.0.1');
server.listen(Number(process.env.PORT||3000),host,()=>console.log(`Rahi Tuition Classes running at http://${host}:${server.address().port} (${demo?'fictional demo data':'private accounts'})`));
for(const sig of ['SIGTERM','SIGINT'])process.on(sig,()=>server.close(async()=>{await db.close();process.exit(0);}));
