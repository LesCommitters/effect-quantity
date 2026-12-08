// Time spent computing, not time waiting: this thread's CPU time, in ms. A loaded machine stretches a test's wall-clock
// time many times over (other processes take the cores) and its own work hardly at all, so a bound on work holds
// whatever else runs; a regression that makes the work itself slow still fails it
export const cpuNow = (): number => {
  const usage = process.threadCpuUsage()
  return (usage.user + usage.system) / 1000
}
