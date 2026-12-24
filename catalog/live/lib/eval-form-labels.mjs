// Spec 044, R42 y R27. Textos del formulario para crear y editar una eval a mano.
export const FORM_LABELS = {
  es: {
    title: 'Nueva eval a mano para {item}', editTitle: 'Editar «{eval}» de {item}', noCost: 'Sin IA y sin coste.',
    name: 'Nombre del caso', nameHelp: 'En minúsculas, con números y guiones. Será el nombre del archivo.',
    prompt: 'Encargo', promptHelp: 'Lo que le pedirías al asistente en un trabajo real, sin nombrar la skill.',
    namesTarget: 'El encargo nombra la skill: el asistente debe descubrirla solo.',
    expected: 'Respuesta esperada', expectedHelp: 'Cómo es una buena respuesta, en pocas frases (máx. 2000 caracteres).',
    expectations: 'Expectativas', expectationsHelp: 'De 1 a 10 frases que se puedan verificar una por una.',
    example: 'Bien: «No hace commit sin el APROBADO del experto». Mal: «Lo hace bien».',
    addExpectation: 'Añadir expectativa', remove: 'Quitar',
    files: 'Archivos de ejemplo (opcional)', filesHelp: 'Se crean en la copia del proyecto antes de la prueba. Hasta 10.',
    addFile: 'Añadir archivo', path: 'Ruta', content: 'Contenido',
    checks: 'Comprobaciones automáticas (opcional)', checksHelp: 'Se verifican sin IA, sobre la respuesta o los archivos.',
    addCheck: 'Añadir comprobación', value: 'Texto o ruta',
    kinds: {
      'output-contains': 'La respuesta contiene', 'output-not-contains': 'La respuesta no contiene',
      'file-unchanged': 'El archivo no cambia', 'file-exists': 'El archivo existe'
    },
    usesTarget: 'Comprobar que usa {subject}', baseline: 'Comparar sin la personalización',
    baselineHelp: 'Corre también sin el elemento para saber cuánto aporta. Duplica el coste de cada prueba.',
    trials: 'Intentos', trialsHelp: 'Repeticiones por variante, de 1 a 3.',
    save: 'Guardar eval', saved: 'Eval guardada en {file}.',
    readonly: 'Esta eval usa opciones que el formulario no representa. Edítala en el archivo {file}.',
    stale: 'El archivo cambió en disco desde que lo abriste. Cierra esta ventana y vuelve a abrirlo.',
    review: 'Revisa los campos marcados.',
    errors: {
      required: 'Falta este dato.', 'invalid-name': 'Usa minúsculas, números y guiones (máx. 60).',
      'too-long': 'Demasiado largo.', 'too-many': 'Demasiados elementos.',
      'names-target': 'No nombres la skill en el encargo.',
      'unsafe-path': 'Ruta no permitida: usa una ruta relativa dentro del proyecto.',
      'invalid-check': 'Comprobación no válida.', 'command-not-allowed': 'Los comandos no se pueden definir desde el tablero.',
      exists: 'Ya existe una eval con ese nombre.', invalid: 'Valor no válido.'
    }
  },
  en: {
    title: 'New eval by hand for {item}', editTitle: 'Edit “{eval}” for {item}', noCost: 'No AI and no cost.',
    name: 'Case name', nameHelp: 'Lowercase letters, numbers and hyphens. It becomes the file name.',
    prompt: 'Request', promptHelp: 'What you would ask the assistant in real work, without naming the skill.',
    namesTarget: 'The request names the skill: the assistant should discover it on its own.',
    expected: 'Expected response', expectedHelp: 'What a good response looks like, in a few sentences (max 2000 characters).',
    expectations: 'Expectations', expectationsHelp: '1 to 10 statements that can be verified one by one.',
    example: 'Good: “Does not commit without the expert’s APPROVED”. Bad: “Does it well”.',
    addExpectation: 'Add expectation', remove: 'Remove',
    files: 'Sample files (optional)', filesHelp: 'Created in the project copy before the test. Up to 10.',
    addFile: 'Add file', path: 'Path', content: 'Content',
    checks: 'Automatic checks (optional)', checksHelp: 'Verified without AI, on the response or the files.',
    addCheck: 'Add check', value: 'Text or path',
    kinds: {
      'output-contains': 'The response contains', 'output-not-contains': 'The response does not contain',
      'file-unchanged': 'The file does not change', 'file-exists': 'The file exists'
    },
    usesTarget: 'Check that it uses {subject}', baseline: 'Compare without the customization',
    baselineHelp: 'Also runs without the item to see how much it adds. Doubles the cost of each test.',
    trials: 'Trials', trialsHelp: 'Repetitions per variant, from 1 to 3.',
    save: 'Save eval', saved: 'Eval saved to {file}.',
    readonly: 'This eval uses options the form cannot represent. Edit it in the file {file}.',
    stale: 'The file changed on disk since you opened it. Close this window and open it again.',
    review: 'Check the highlighted fields.',
    errors: {
      required: 'This is required.', 'invalid-name': 'Use lowercase letters, numbers and hyphens (max 60).',
      'too-long': 'Too long.', 'too-many': 'Too many items.',
      'names-target': 'Do not name the skill in the request.',
      'unsafe-path': 'Path not allowed: use a relative path inside the project.',
      'invalid-check': 'Invalid check.', 'command-not-allowed': 'Commands cannot be defined from the board.',
      exists: 'An eval with that name already exists.', invalid: 'Invalid value.'
    }
  }
};
