// Check that this Node can run Stride's scripts (plain `node file.ts` needs 22.18 or newer).
const [major, minor] = process.versions.node.split(".").map(Number);
const ok = major > 22 || (major === 22 && minor >= 18);
if (ok) {
  console.log(`Node ${process.versions.node}: OK`);
} else {
  console.error(`Node ${process.versions.node} is too old. Stride's scripts need Node 22.18 or newer: https://nodejs.org`);
  process.exit(1);
}
