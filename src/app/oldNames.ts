// Jusqu'à la version 0.2.72, les préférences gardées par la fenêtre portaient un ancien préfixe. Elles sont
// renommées au premier lancement, pour ne rien redemander (son, conseils suivis, type d'analyse, film déjà vu).

const OLD = "cmm.";
const NEW = "cleanpeak.";

export function renameOldKeys(store: Storage = localStorage) {
  for (const k of Object.keys(store).filter((k) => k.startsWith(OLD))) {
    const to = NEW + k.slice(OLD.length);
    if (store.getItem(to) === null) store.setItem(to, store.getItem(k)!);
    store.removeItem(k);
  }
}
