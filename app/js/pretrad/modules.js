/**
 * modules.js - Pretraducir's AI modules as the rest of UMBRA names them (pure data). Each one has its own
 * provider and model in Ajustes > Modulos (registry.js, as the review modules), and its own line in the
 * record of AI use. They are NOT review modules: Revisar and the planner never read this list.
 *
 * role: the model slot ('deep' = the strongest model, 'triage' = an economical one is enough).
 */
export const PRETRAD_MODULES = [
  { id: 'pretrad', label: 'Pretraducir', short: 'Pretraducir', role: 'deep',
    desc: 'Traduce cada tanda con tu estilo: tu manual, tus normas, tu parte revisada, tus referencias y Legacy.' },
  { id: 'pretradLearn', label: 'Aprender de tus revisiones', short: 'Aprender', role: 'triage',
    desc: 'Compara la pretraducci\u00f3n con tu revisi\u00f3n y redacta normas nuevas; tambi\u00e9n consolida normas y corrige avisos.' },
  { id: 'pretradNames', label: 'Traducir nombres', short: 'Nombres', role: 'triage',
    desc: 'Propone la forma espa\u00f1ola de los nombres enmascarados que no la tienen. Solo viaja la lista de nombres.' }
];

export function pretradModuleById(id) {
  return PRETRAD_MODULES.find(m => m.id === id) || null;
}
