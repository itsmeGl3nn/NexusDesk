// Both Vite and the standalone esbuild checks must enforce the same boundary.
export function isPrivateModule(id) {
  return /(?:^|\/)src\/(?:services\/|store\/authStore\.|pages\/LoginPage\.|App\.tsx(?:$|\?))/.test(id.replaceAll('\\', '/'));
}
