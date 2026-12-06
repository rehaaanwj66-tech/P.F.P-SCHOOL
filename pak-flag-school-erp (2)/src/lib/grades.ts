import type {Exam, ExamMark, GradingRule, Student} from '../types/erp';

export function evaluateGrade(percentage: number, rules: GradingRule[]): GradingRule {
  const sorted = [...rules].sort((a, b) => b.minPercentage - a.minPercentage);
  for (const r of sorted) {
    if (percentage >= r.minPercentage) return r;
  }
  return sorted[sorted.length - 1] || {grade: 'F', minPercentage: 0, remarks: 'Fail', pass: false};
}

export interface StudentResultSummary {
  student: Student;
  subjects: Array<{
    subject: string;
    totalMarks: number;
    obtainedMarks: number;
    percentage: number;
    grade: string;
    pass: boolean;
    missing: boolean;
    remarks?: string;
  }>;
  missingSubjects: string[];
  totalMarks: number;
  obtainedMarks: number;
  percentage: number;
  grade: string;
  remarks: string;
  pass: boolean;
  position: number;
}

export function computeExamResultsForClass(
  students: Student[],
  exam: Exam,
  allMarks: ExamMark[],
  gradingRules: GradingRule[],
  passingPercentage: number,
): StudentResultSummary[] {
  const expectedSubjects = exam.timetable.map((t) => ({
    subject: t.subject,
    totalMarks: t.totalMarks || exam.totalMarksDefault || 100,
  }));

  const rawSummaries = students.map((student) => {
    const stMarks = allMarks.filter((m) => m.examId === exam.id && m.studentId === student.id);
    const subjectsList =
      expectedSubjects.length > 0
        ? expectedSubjects
        : stMarks.map((m) => ({subject: m.subject, totalMarks: m.totalMarks}));

    const missingSubjects: string[] = [];
    const subjects = subjectsList.map((item) => {
      const found = stMarks.find((m) => m.subject.toLowerCase() === item.subject.toLowerCase());
      if (!found) {
        missingSubjects.push(item.subject);
        return {
          subject: item.subject,
          totalMarks: item.totalMarks,
          obtainedMarks: 0,
          percentage: 0,
          grade: '-',
          pass: false,
          missing: true,
          remarks: '',
        };
      }
      const pct = found.totalMarks > 0 ? (found.obtainedMarks / found.totalMarks) * 100 : 0;
      const g = evaluateGrade(pct, gradingRules);
      return {
        subject: item.subject,
        totalMarks: found.totalMarks,
        obtainedMarks: found.obtainedMarks,
        percentage: Number(pct.toFixed(1)),
        grade: g.grade,
        pass: pct >= passingPercentage && g.pass,
        missing: false,
        remarks: found.remarks || '',
      };
    });

    const totalMarks = subjects.reduce((acc, s) => acc + s.totalMarks, 0);
    const obtainedMarks = subjects.reduce((acc, s) => acc + s.obtainedMarks, 0);
    const percentage = totalMarks > 0 ? Number(((obtainedMarks / totalMarks) * 100).toFixed(2)) : 0;
    const overallGrade = evaluateGrade(percentage, gradingRules);
    const allSubjectsPassed = subjects.length > 0 && subjects.every((s) => !s.missing && s.pass);
    const pass = percentage >= passingPercentage && overallGrade.pass && allSubjectsPassed;

    return {
      student,
      subjects,
      missingSubjects,
      totalMarks,
      obtainedMarks,
      percentage,
      grade: overallGrade.grade,
      remarks: overallGrade.remarks,
      pass,
      position: 0,
    };
  });

  const ranked = [...rawSummaries].sort((a, b) => b.obtainedMarks - a.obtainedMarks);
  ranked.forEach((item, idx) => {
    item.position = idx + 1;
  });

  return rawSummaries.map((item) => {
    const found = ranked.find((r) => r.student.id === item.student.id);
    return {...item, position: found?.position ?? 1};
  });
}

export function ordinalSuffix(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
