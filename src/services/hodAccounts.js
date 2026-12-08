// Department codes refer to the existing departments table, not login suffixes.
const HOD_ACCOUNTS = [
  ['HODME', 'hodmech@ajiet.edu.in', 'ME'],
  ['HODCSE', 'hodcseajiet@ajiet.edu.in', 'CSE'],
  ['HODMCA', 'hodmca@ajiet.edu.in', 'MCA'],
  ['HODMBA', 'hodmba@ajiet.edu.in', 'MBA'],
  ['HODECE', 'hodece@ajiet.edu.in', 'EC'],
  ['HODAIML', 'hodaiml@ajiet.edu.in', 'CSEAIML'],
  ['HODAIDS', 'hodaids@ajiet.edu.in', 'AIDS'],
  ['HODICB', 'hodicb@ajiet.edu.in', 'CSEIOT'],
  ['HODCV', 'hodcivil@ajiet.edu.in', 'CE'],
  ['HODDUMMY', 'ic@ajiet.edu.in', 'TEST'],
].map(([username, email, deptCode]) => ({ username, email, deptCode }));

module.exports = { HOD_ACCOUNTS };
