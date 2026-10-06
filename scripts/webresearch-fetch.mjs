import fs from "node:fs";
import path from "node:path";
const SOURCES = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const OUT = "research/sources/raw";
fs.mkdirSync(OUT, { recursive: true });
const UA = { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36" };
const strip = (h) => h.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
for (const s of SOURCES) {
  try {
    const res = await fetch(s.url, { headers: UA, redirect: "follow" });
    const body = await res.text();
    const text = /<html|<!doctype/i.test(body.slice(0, 2000)) ? strip(body) : body;
    fs.writeFileSync(path.join(OUT, s.id + ".txt"), "URL: " + s.url + "\nSTATUS: " + res.status + "\nNOTE: " + s.note + "\n\n" + text);
    console.log(String(res.status).padEnd(4), s.id.padEnd(26), String(text.length).padStart(8));
  } catch (e) { console.log("ERR ", s.id.padEnd(26), String(e.message).slice(0, 50)); }
}
