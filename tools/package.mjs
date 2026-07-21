import archiver from "archiver";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";

const root = process.cwd();
const dist = path.join(root, "dist");
const artifacts = path.join(root, "artifacts");
const packageMetadata = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const version = packageMetadata.version;

for (const required of ["manifest.json", "index.html"]) {
  if (!fs.existsSync(path.join(dist, required))) {
    throw new Error(`Missing dist/${required}; run npm run build first.`);
  }
}

fs.mkdirSync(artifacts, { recursive: true });

async function createArchive(extension) {
  const target = path.join(artifacts, `ps-cloud-ai-painting-plugin-${version}.${extension}`);
  await new Promise((resolve, reject) => {
    const output = fs.createWriteStream(target);
    const archive = archiver("zip", { zlib: { level: 9 } });
    output.on("close", resolve);
    archive.on("error", reject);
    archive.pipe(output);
    archive.directory(dist, false);
    archive.finalize();
  });
  return target;
}

const zip = await createArchive("zip");
const ccx = await createArchive("ccx");
console.log(JSON.stringify({ zip, ccx }, null, 2));
