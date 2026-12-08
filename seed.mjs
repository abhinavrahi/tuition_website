import { randomUUID } from 'node:crypto';
export const day = (offset = 0) => { const d = new Date(); d.setUTCDate(d.getUTCDate() + offset); return d.toISOString().slice(0, 10); };
export async function seed(db, hashPassword, demo) {
  const q = db.query;
  if ((await q('SELECT id FROM users LIMIT 1')).length) return;
  const teacherEmail = process.env.TEACHER_EMAIL || (demo ? 'teacher@rahi.demo' : '');
  const teacherPassword = process.env.TEACHER_PASSWORD || (demo ? 'Teach@Rahi2026' : '');
  if (!teacherEmail || teacherPassword.length < 12) throw new Error('Set TEACHER_EMAIL and a TEACHER_PASSWORD of at least 12 characters.');
  await q('BEGIN');
  try {
    await q('INSERT INTO users VALUES(?,?,?,?,?,?,?)', [randomUUID(), teacherEmail.toLowerCase(), process.env.TEACHER_NAME || 'Snehlata Rahi', 'teacher', null, await hashPassword(teacherPassword), 0]);
    if (demo) {
      const names = [['Aarav Sharma','Meera Sharma', '9', 'Evening A', '#e6ede5'],['Ananya Deshmukh','Priya Deshmukh','10','Evening B','#f6e7df'],['Vihaan Joshi','Neha Joshi','9','Evening A','#e4eaf4'],['Isha Patil','Sunita Patil','10','Evening B','#f1e8f3'],['Kabir Mehta','Pooja Mehta','9','Evening A','#faefd8'],['Diya Kulkarni','Anjali Kulkarni','10','Evening B','#e2efed'],['Rohan Verma','Kavita Verma','9','Evening A','#f6e4e3'],['Saanvi Rao','Rekha Rao','10','Evening B','#ece8dd']];
      const learnerHash = await hashPassword('Learn@Rahi2026');
      const parentHash = await hashPassword('Parent@Rahi2026');
      for (const [i, [name,parent,grade,batch,color]] of names.entries()) {
        const id = `student-${i+1}`;
        await q('INSERT INTO students VALUES(?,?,?,?,?,?,?,?,?)',[id,name,grade,batch,parent,'',JSON.stringify(['Mathematics','Science','English']),day(-90),color]);
        for (const [role,hash] of [['student',learnerHash],['parent',parentHash]]) await q('INSERT INTO users VALUES(?,?,?,?,?,?,?)',[randomUUID(),`${name.split(' ')[0].toLowerCase()}${role==='parent'?'.parent':''}@rahi.demo`,role==='parent'?parent:name,role,id,hash,0]);
        for (const [j,subject] of ['Mathematics','Science','English'].entries()) await q('INSERT INTO progress VALUES(?,?,?,?,?,?)',[randomUUID(),id,subject,[84,92,68,88,56,91,74,86][i]+(j===1?3:j===2?-4:0),90,day(-i%3)]);
        for(let a=1;a<=12;a++) await q('INSERT INTO attendance VALUES(?,?,?,?)',[randomUUID(),id,day(-a),a===(i+2)?'absent':'present']);
      }
      const assignments = [['hw-1','Quadratic equations: worksheet 04','Mathematics','Solve questions 1-10. Show the factorisation steps and check each answer by substitution.',day(2),'all'],['hw-2','Light and reflection','Science','Draw a labelled ray diagram for a concave mirror. Explain any two real-life applications.',day(3),'all'],['hw-3','A letter to your future self','English','Write an informal letter in 150-180 words. Focus on paragraph structure and a thoughtful closing.',day(-1),'all']];
      for (const h of assignments) await q('INSERT INTO homework VALUES(?,?,?,?,?,?,?)',[...h,new Date().toISOString()]);
      for (let i=1;i<=6;i++) await q('INSERT INTO submissions VALUES(?,?,?,?,?,?,?)',[randomUUID(),'hw-3',`student-${i}`,'Dear future me, I hope you have continued to be curious and kind. This year I am working on reading more and practising every day.','reviewed','Thoughtful ideas. Work on punctuation in longer sentences.',new Date().toISOString()]);
      const tests=[['test-1','Weekly assessment 01','Mathematics',day(-28),50,'Linear equations','all'],['test-2','Weekly assessment 02','Science',day(-21),50,'Motion and force','all'],['test-3','Weekly assessment 03','English',day(-14),50,'Grammar and comprehension','all'],['test-4','Weekly assessment 04','Mathematics',day(-7),50,'Polynomials','all'],['test-5','Unit test: Algebra','Mathematics',day(4),50,'Quadratic equations and polynomials. Bring a geometry box.','all'],['test-6','Science checkpoint','Science',day(7),40,'Light, reflection and refraction.','all']];
      for(const t of tests) await q('INSERT INTO tests VALUES(?,?,?,?,?,?,?)',t);
      for(let s=1;s<=8;s++) for(let t=1;t<=4;t++) await q('INSERT INTO scores VALUES(?,?,?,?,?)',[randomUUID(),`test-${t}`,`student-${s}`,Math.min(49,Math.round([40,44,31,41,25,43,34,40][s-1]+t-4)),'Keep practising a little every day.']);
      for(const [student,body,category] of [['student-1','Aarav is showing steady progress in algebra. Practise word problems for 15 minutes each day.','Progress'],['student-2','Excellent work in the science assessment. Keep explaining the reasoning behind each answer.','Achievement'],['student-5','Let us focus on the fundamentals of factorisation this week. Please complete the practice questions.','Needs attention'],['student-3','Good classroom participation. Remember to check calculations before submitting.','Progress']]) await q('INSERT INTO remarks VALUES(?,?,?,?,?)',[randomUUID(),student,body,category,new Date().toISOString()]);
      const questions=[['p1','Factorisation warm-up','Mathematics','What are the roots of x² - 5x + 6 = 0?',['2 and 3','1 and 6','-2 and -3','0 and 5'],0,'x² - 5x + 6 = (x - 2)(x - 3). Setting each factor to zero gives x = 2 or x = 3.'],['p2','Laws of motion','Science','Which quantity is the product of mass and acceleration?',['Momentum','Force','Speed','Energy'],1,'Newton’s second law states F = m × a. Force is measured in newtons.'],['p3','Grammar checkpoint','English','Choose the correct sentence.',['She have finished her work.','She has finish her work.','She has finished her work.','She having finished her work.'],2,'The present perfect uses has/have + past participle. With “she”, use “has finished”.'],['p4','Quick algebra','Mathematics','If 3x + 7 = 22, what is x?',['3','5','7','9'],1,'Subtract 7 from both sides: 3x = 15. Divide by 3: x = 5.']];
      for (const p of questions) await q('INSERT INTO practice VALUES(?,?,?,?,?,?,?,?)',[...p.slice(0,4),JSON.stringify(p[4]),p[5],p[6],'all']);
    }
    await q('COMMIT');
  } catch(e) { await q('ROLLBACK'); throw e; }
}
