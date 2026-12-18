// Department codes refer to the existing departments table, not login suffixes.
const HOD_ACCOUNTS = [
  ['HODME', 'hodmech@ajiet.edu.in', 'ME'],
  ['HODCS', 'hodcseajiet@ajiet.edu.in', 'CSE'],
  ['HODMC', 'hodmca@ajiet.edu.in', 'MCA'],
  ['HODMB', 'hodmba@ajiet.edu.in', 'MBA'],
  ['HODEC', 'hodece@ajiet.edu.in', 'EC'],
  ['HODAI', 'hodaiml@ajiet.edu.in', 'CSEAIML'],
  ['HODAD', 'hodaids@ajiet.edu.in', 'AIDS'],
  ['HODIC', 'hodicb@ajiet.edu.in', 'CSEIOT'],
  ['HODCV', 'hodcivil@ajiet.edu.in', 'CE'],
  ['HODIS', 'hodise@ajiet.edu.in', 'ISE'],
  ['HODXY', 'ajieterp@ajiet.edu.in', 'TEST'],
  ['HODAB', 'mmanikandap.ei20@rvce.edu.in', 'TEST'],
].map(([username, email, deptCode]) => ({ username, email, deptCode }));

module.exports = { HOD_ACCOUNTS };
