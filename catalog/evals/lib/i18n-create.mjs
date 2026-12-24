// i18n-create.mjs — textos de crear evals en es y en (spec 044, R30, R42). Responsabilidad ÚNICA: lo que se dice
// al guardar una propuesta o una eval, nombrar los campos de una eval escrita a mano y explicar cada error junto
// a su campo. Razón de cambio: la redacción.
// Paridad exacta de claves.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

export const CREATE_MESSAGES = {
  es: {
    proposalSaved: (path, cost) => `Propuesta guardada en ${path}. Coste de IA ${cost}.`,
    proposalAccept: (id, n) => `Revisa la propuesta antes de ejecutar node .chalc/evals.mjs accept ${id} ${n} [--case <nombre>]…`,
    evalWritten: path => `Eval creada en ${path}.`,
    evalKept: path => `Se conservó la eval existente en ${path}.`,
    createFields: { name: 'nombre del caso', prompt: 'encargo', expected: 'respuesta esperada', expectations: 'expectativas', files: 'archivos de ejemplo', checks: 'comprobaciones', trials: 'intentos', baseline: 'comparación', split: 'partición', referenceGood: 'respuesta de referencia buena', referenceBad: 'respuesta de referencia mala' },
    createErrors: {
      required: (field, n) => `Falta ${field}${n ? ` (n.º ${n})` : ''}.`,
      'invalid-name': field => `El ${field} solo admite minúsculas, números y guiones (hasta 60), y empieza por letra o número.`,
      'too-long': (field, n) => `Demasiado largo: ${field}${n ? ` (n.º ${n})` : ''}.`,
      'too-many': field => `Demasiados elementos en ${field}: el máximo es 10.`,
      'names-target': field => `El ${field} nombra la skill: descríbelo como un trabajo real para que el asistente la descubra solo.`,
      'unsafe-path': (field, n) => `Ruta no admitida en ${field}${n ? ` (n.º ${n})` : ''}: usa una ruta relativa dentro del proyecto.`,
      'invalid-check': (field, n) => `Tipo no admitido en ${field}${n ? ` (n.º ${n})` : ''}.`,
      'command-not-allowed': field => `No se admiten órdenes en ${field}: añádelas a mano en el archivo de la eval.`,
      exists: field => `Ya existe una eval con ese ${field}; elige otro. No se sobrescribe.`,
      invalid: (field, n) => `Valor no válido en ${field}${n ? ` (n.º ${n})` : ''}.`
    }
  },
  en: {
    proposalSaved: (path, cost) => `Proposal saved in ${path}. AI cost ${cost}.`,
    proposalAccept: (id, n) => `Review the proposal before running node .chalc/evals.mjs accept ${id} ${n} [--case <name>]…`,
    evalWritten: path => `Created eval at ${path}.`,
    evalKept: path => `Kept the existing eval at ${path}.`,
    createFields: { name: 'case name', prompt: 'task', expected: 'expected answer', expectations: 'expectations', files: 'sample files', checks: 'checks', trials: 'trials', baseline: 'comparison', split: 'split', referenceGood: 'good reference answer', referenceBad: 'bad reference answer' },
    createErrors: {
      required: (field, n) => `Missing ${field}${n ? ` (no. ${n})` : ''}.`,
      'invalid-name': field => `The ${field} only allows lowercase letters, numbers and hyphens (up to 60), starting with a letter or number.`,
      'too-long': (field, n) => `Too long: ${field}${n ? ` (no. ${n})` : ''}.`,
      'too-many': field => `Too many entries in ${field}: the maximum is 10.`,
      'names-target': field => `The ${field} names the skill: describe it as real work so the assistant finds it on its own.`,
      'unsafe-path': (field, n) => `Path not allowed in ${field}${n ? ` (no. ${n})` : ''}: use a relative path inside the project.`,
      'invalid-check': (field, n) => `Type not allowed in ${field}${n ? ` (no. ${n})` : ''}.`,
      'command-not-allowed': field => `Commands are not allowed in ${field}: add them by hand in the eval file.`,
      exists: field => `An eval with that ${field} already exists; choose another. Nothing is overwritten.`,
      invalid: (field, n) => `Invalid value in ${field}${n ? ` (no. ${n})` : ''}.`
    }
  }
};
