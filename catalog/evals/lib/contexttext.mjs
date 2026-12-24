// contexttext.mjs — textos del contexto de código al crear evals con IA (spec 044, R43), en es y en.
// Responsabilidad ÚNICA: lo que lee una persona sobre los archivos de contexto. Paridad exacta de claves.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

export const CONTEXT_TEXT = {
  es: {
    contextPlan: paths => `Archivos de contexto que elegiste: ${paths.join(', ')}. Nunca se envían secretos ni archivos ignorados por git.`,
    contextInvalid: path => `El archivo de contexto «${path}» no se puede enviar. Indica hasta 10 rutas relativas de archivos de texto del proyecto que no sean secretos ni estén ignorados por git.`,
    contextUsed: paths => `Archivos del proyecto enviados como contexto: ${paths.join(', ')}.`
  },
  en: {
    contextPlan: paths => `Context files you chose: ${paths.join(', ')}. Secrets and git-ignored files are never sent.`,
    contextInvalid: path => `The context file "${path}" cannot be sent. Give up to 10 relative paths to project text files that are neither secrets nor ignored by git.`,
    contextUsed: paths => `Project files sent as context: ${paths.join(', ')}.`
  }
};

export const contextTextOf = lang => CONTEXT_TEXT[lang] || CONTEXT_TEXT.en;
