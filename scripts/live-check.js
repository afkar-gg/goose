const { runStandaloneRealEnvironmentTest, formatEnvironmentTestReport } = require('../src/services/realEnvironmentTestService');

runStandaloneRealEnvironmentTest().then((result) => {
  console.log(result.skipped ? result.reason : formatEnvironmentTestReport(result));
  if (!result.ok) process.exitCode = 1;
}).catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
