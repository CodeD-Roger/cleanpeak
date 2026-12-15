# Sécurité

CleanPeak manipule des fichiers personnels : la sûreté est une fonctionnalité.

## Invariants

- **Aucune suppression** en alpha. Le nettoyage déplace les fichiers en quarantaine
  (`%LOCALAPPDATA%\CleanPeakData\quarantine`), sur le même volume, par renommage atomique. Pas de
  repli vers une copie ou une suppression si le renommage échoue.
- L'interface ne transmet que des **identifiants opaques** liés à une session d'analyse
  **expirable (30 min) et à usage unique**. Le moteur dérive racines et règles.
- Revalidation au moment de la mutation (Windows) : ouverture sans suivre les reparse points et
  en **accès exclusif** (fichier utilisé → ignoré), comparaison identité (volume + index), taille et
  date, vérification du **chemin final réel** sous la racine, puis renommage **par le handle**.
- Jamais suivis : liens symboliques, jonctions, points de montage, espaces réservés nuagiques
  (OneDrive), fichiers système, périphériques, chemins réseau, flux ADS. Fichiers à liens physiques
  multiples ignorés.
- Restauration sans écrasement (renommage « (restored N) ») et uniquement sous la racine d'origine.
- Aucune donnée ne quitte la machine. Aucune commande shell construite par concaténation.

## Signaler une vulnérabilité

Le dépôt est privé pour l'instant. Écrire au mainteneur directement, sans ouvrir de ticket public.
