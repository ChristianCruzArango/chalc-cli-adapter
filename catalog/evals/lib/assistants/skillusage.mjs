// Spec 044, R36. Reconocer lecturas observables sin interpretar ni ejecutar el comando.
const READER = /^(?:cat|sed|head|tail|less|more|bat|rg|grep|awk|nl|type|Get-Content)$/i;

function remember(skills, name) {
  if (typeof name === 'string' && name && !skills.includes(name)) skills.push(name);
}

function readPath(skills, path, shell) {
  if (typeof path !== 'string') return;
  const parts = path.split(/[\\/]/);
  if (parts.at(-1) !== 'SKILL.md' || (shell && parts.at(-3) !== 'skills')) return;
  const name = parts.at(-2);
  if (name !== '.' && name !== '..') remember(skills, name);
}

export function collectCommandSkills(command, skills) {
  if (typeof command !== 'string') return;
  // Codex puede envolver la orden en «bash -lc "…"». Solo se miran argumentos de lectores.
  const unwrapped = command.replace(/^(?:\S*\/)?(?:bash|sh|zsh)\s+-[a-z]*c\s+/, '');
  const body = unwrapped !== command && /^['"]/.test(unwrapped) && unwrapped.at(-1) === unwrapped[0]
    ? unwrapped.slice(1, -1) : unwrapped;
  let reader = null;
  // Mantener juntas las palabras entre comillas y no confundir un destino con un archivo leído.
  for (const [token] of body.matchAll(/"[^"\r\n]*"|'[^'\r\n]*'|[;&|\r\n>]|[^\s'";&|>]+/g)) {
    if (/^[;&|\r\n]$/.test(token)) { reader = null; continue; }
    if (token === '>' || token.startsWith('#')) { reader = false; continue; }
    const arg = /^['"]/.test(token) ? token.slice(1, -1) : token;
    if (reader === null) reader = READER.test(arg.split('/').at(-1));
    else if (reader) readPath(skills, arg, true);
  }
}

export function collectUsage(name, input, skills, agents) {
  if (name === 'Task' || name === 'Agent') remember(agents, input?.subagent_type);
  if (name === 'Skill') remember(skills, input?.skill);
  if (name === 'Read') readPath(skills, input?.file_path ?? input?.path, false);
  if (name === 'Bash') collectCommandSkills(input?.command, skills);
}
