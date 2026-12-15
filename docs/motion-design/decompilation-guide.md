# Analyse statique de CleanMyMac X depuis Ubuntu 26.04 x86_64

Recherche et essais du **15 décembre 2026**. Cadre : accord de recherche MacPaw indiqué dans le brief et `CLAUDE.md`. Objectif : préparer une analyse reproductible des techniques visuelles et de la structure des modules. Les ressources et le code propriétaires restent hors dépôt ; CleanPeak conserve une implémentation et des visuels originaux.

## 1. Résultat et limites

Le pipeline Linux utilisable est : **7-Zip → bundle → LLVM/radare2/Ghidra + parseurs NIB/plist/CAR**. Il ne nécessite ni Xcode, ni exécution de l'application, ni Wine. La décompilation produit des représentations intermédiaires et du pseudocode, pas les sources originales.

Un vrai DMG a été téléchargé et extrait pendant cette mission :

| Élément | Valeur observée |
|---|---|
| URL | `https://dl.devmate.com/com.macpaw.CleanMyMac4/CleanMyMacX.dmg` |
| Taille | 126 468 319 octets |
| SHA-256 | `a7e33cdbeb7d43b1c6c5665906e14584073a5a14c20f7634d528f0d739ba3660` |
| Identifiant | `com.macpaw.CleanMyMac4` |
| Version / build | `4.15.15` / `41515.0.2611111728` |
| Exécutable principal | Mach-O universel x86_64 + arm64 |
| Système de fichiers | HFS+, partition `4.hfs` |
| Bundle extrait | `extracted/CleanMyMac X/CleanMyMac X.app` |
| Ressources, sans suivre les liens symboliques | 10 `.car`, 289 fichiers `.nib`, 103 `.plist`, 28 `.png`, 2 `.pdf` |
| Metal | Aucun fichier nommé `.metallib` ou `.air` dans ce bundle |
| NIB | Les 289 fichiers commencent par `NIBArchive` ; tous lus par `nibarchive 1.1.0` |

Ces chiffres concernent **ce build**, pas toutes les versions de CleanMyMac. L'absence de fichiers Metal ne prouve pas l'absence de shaders : bibliothèques embarquées, compilation à l'exécution, effets système ou ressources dans d'autres conteneurs restent possibles. Aucune durée d'animation propriétaire n'est affirmée par ce guide.

L'ancienne URL `https://download.macpaw.com/CleanMyMac/CleanMyMacX.dmg` a retourné **HTTP 404**. La [fiche App Store publiée par MacPaw](https://apps.apple.com/cn/app/cleanmymac/id1339170533?mt=12) mentionne le lien DevMate utilisé ici. La [page d'installation de CleanMyMac X](https://macpaw.com/support/cleanmymac-x/knowledgebase/installation-activation) renvoie désormais vers le téléchargement du nouveau CleanMyMac : toujours vérifier l'identifiant et la version du bundle reçu.

## 2. Préparer l'atelier et installer les outils

Exécuter les blocs dans **Bash**, dans le même terminal, dans l'ordre. Utiliser un dossier neuf pour une nouvelle version ; garder les extractions hors du dépôt. Prévoir plusieurs Go disponibles. `/tmp` est un tmpfs avec quota sur le serveur et a interrompu un gros téléchargement pendant les essais.

```bash
export WORK="$HOME/atelier/projet-nettoyeur/decompilation-2026-12-15"
export TOOLS="$WORK/tools"
export OUT="$WORK/mesure"
mkdir -p "$TOOLS" "$OUT" "$WORK/input" "$WORK/extracted"

apt-cache policy 7zip dmg2img radare2 clang llvm golang-go openjdk-25-jdk-headless
sudo apt-get install -y --no-install-recommends \
  7zip dmg2img radare2 clang llvm golang-go openjdk-25-jdk-headless \
  python3-venv git curl unzip file binutils ripgrep

export PATH="/usr/lib/llvm-21/bin:$PATH"
command -v 7z r2 rabin2 clang llvm-lipo llvm-objdump llvm-dis go
```

Ubuntu 26.04 propose bien les paquets `7zip`, `radare2`, `llvm` et `clang` : inutile de supposer radare2 absent d'APT. Le paquet `7zip` testé fournit **`7z`**, pas `7zz`. Préférer ce paquet actuel aux anciennes recettes `p7zip-full`. Les commandes suivantes ne requièrent pas sudo, sauf la solution de montage facultative.

Les outils d'investigation sont externes au projet : aucune dépendance ajoutée à Cargo/npm. Notamment `nibarchive` est GPL-3.0 ; ne pas intégrer son code dans CleanPeak. `carfile-go` est MIT et Ghidra est Apache-2.0 ; consulter les licences des composants avant toute redistribution.

## 3. Télécharger et extraire le DMG

### Voie principale, sans montage

```bash
export DMG="$WORK/input/CleanMyMacX.dmg"
curl --fail --location --retry 2 \
  'https://dl.devmate.com/com.macpaw.CleanMyMac4/CleanMyMacX.dmg' \
  -o "$DMG"
sha256sum "$DMG" | tee "$OUT/dmg.sha256"
7z l "$DMG" > "$OUT/dmg-list.txt"
7z x "$DMG" -o"$WORK/extracted" > "$OUT/dmg-extraction.log"
find "$WORK/extracted" -type d -name '*.app' -prune -print
export APP="$WORK/extracted/CleanMyMac X/CleanMyMac X.app"
test -f "$APP/Contents/Info.plist"
```

**Testé sur le DMG ci-dessus** : 7-Zip a traversé directement le conteneur DMG puis HFS+, avec `Everything is Ok`. `-o"chemin"` est une seule option : ne pas écrire `-o chemin`. Le nom du volume peut ajouter un niveau de dossier.

[7-Zip](https://www.7-zip.org/) sait lire DMG, HFS et APFS, mais cela ne garantit pas chaque variante de compression/chiffrement. Si l'extraction produit seulement une image `4.hfs`, la passer une seconde fois à `7z x`, avec un autre dossier de sortie. Adapter le nom au listing ; ne pas choisir aveuglément le plus gros fichier. Exemple de repli, **non nécessaire sur notre DMG** :

```bash
7z l "$WORK/extracted/4.hfs"
7z x "$WORK/extracted/4.hfs" -o"$WORK/volume"
find "$WORK/volume" -type d -name '*.app' -prune -print
```

### Repli dmg2img et différences entre systèmes de fichiers

`dmg2img` décompresse le conteneur ; il ne convertit pas APFS en HFS+. Une image entière peut encore contenir une table de partitions. Commencer sans montage :

```bash
dmg2img -l "$DMG"
dmg2img "$DMG" "$WORK/volume.img"
7z l "$WORK/volume.img"
7z x "$WORK/volume.img" -o"$WORK/from-img"
```

**Testé :** conversion du DMG en image brute réussie et listing de cette image par 7-Zip réussi.

Si cela échoue et que le listing de **ce DMG** confirme `Apple_HFS` à l'index 4, extraire uniquement cette partition. L'index de `dmg2img` n'est pas nécessairement un numéro de partition Linux. [Exemple HFS documenté](https://github.com/0x09/hfsfuse).

```bash
# Facultatif : index 4 à remplacer d'après dmg2img -l.
dmg2img -p 4 "$DMG" "$WORK/hfs-volume.img"
mkdir -p "$WORK/mnt"
sudo mount -t hfsplus -o loop,ro,nosuid,nodev,noexec \
  "$WORK/hfs-volume.img" "$WORK/mnt"
cp -a "$WORK/mnt/CleanMyMac X.app" "$WORK/"
sudo umount "$WORK/mnt"
```

Ce montage n'a pas été nécessaire ni testé pendant la mission. Ne pas monter un conteneur partitionné entier comme s'il était un volume HFS+. Pour APFS, rester sur 7-Zip si possible ; `apfs-fuse` est une piste de lecture FUSE à valider selon le volume. Ne jamais utiliser `-t hfsplus` pour APFS.

| Outil | Utilité sur Linux |
|---|---|
| `hfsutils` | Ancien HFS ; pas une solution générale pour HFS+ ou APFS |
| `dmg2img` | Conversion UDIF vers image brute ; certaines compressions récentes peuvent échouer |
| `darling-dmg` | [Module FUSE HFS+](https://github.com/darlinghq/darling-dmg), distinct de l'environnement Darling complet ; repli non testé |
| Darling complet | Inutile pour lire statiquement les ressources ; pas une garantie d'exécution de CleanMyMac |
| Wine | Exécute des programmes Windows, pas des outils Mach-O macOS |

## 4. Inventorier et sélectionner le binaire

Lire le nom de l'exécutable dans `Info.plist` plutôt que le deviner :

```bash
export BINARY="$APP/Contents/MacOS/$(python3 - "$APP/Contents/Info.plist" <<'PY'
import plistlib, sys
with open(sys.argv[1], 'rb') as f:
    print(plistlib.load(f)['CFBundleExecutable'])
PY
)"
python3 - "$APP/Contents/Info.plist" <<'PY'
import plistlib, sys
with open(sys.argv[1], 'rb') as f:
    d = plistlib.load(f)
for k in ('CFBundleIdentifier', 'CFBundleShortVersionString', 'CFBundleVersion'):
    print(k, d.get(k))
PY
file "$BINARY"
find "$APP" -type f -print0 | xargs -0 file > "$OUT/files.txt"
rg 'Mach-O' "$OUT/files.txt" > "$OUT/macho-files.txt"
find "$APP" -type f \( -iname '*.metallib' -o -iname '*.air' \
  -o -iname '*.metal' -o -iname '*.car' -o -iname '*.nib' \
  -o -iname '*.plist' -o -iname '*.caar' -o -iname '*.scn' \
  -o -iname '*.sks' -o -iname '*.json' \) -print > "$OUT/resources.txt"
```

Parcourir aussi `Contents/Frameworks`, `Contents/PlugIns`, `Contents/XPCServices`, `Contents/Library/LoginItems` et les `.bundle`. Les frameworks contiennent souvent des liens vers `Versions/A` : ne pas suivre récursivement les liens pour éviter les doubles comptes. Le bundle observé contient notamment `CMMMainAppUI.framework` et `CMMUIKit.framework`, candidats à examiner en plus du binaire principal.

## 5. Mach-O : LLVM puis radare2

### Séparer les architectures et remplacer otool

```bash
llvm-lipo -info "$BINARY"
mkdir -p "$OUT/macho"
llvm-lipo "$BINARY" -thin x86_64 -output "$OUT/macho/main-x86_64"
llvm-lipo "$BINARY" -thin arm64 -output "$OUT/macho/main-arm64"
export THIN="$OUT/macho/main-arm64"
llvm-objdump --macho --private-headers "$THIN" > "$OUT/macho/load-commands.txt"
llvm-objdump --macho --dylibs-used "$THIN" > "$OUT/macho/libraries.txt"
llvm-objdump --macho --section-headers "$THIN" > "$OUT/macho/sections.txt"
llvm-objdump --macho --objc-meta-data "$THIN" > "$OUT/macho/objc.txt"
llvm-nm "$THIN" > "$OUT/macho/symbols.txt"
llvm-objdump --macho --disassemble "$THIN" > "$OUT/macho/disassembly.txt" 2> "$OUT/macho/disassembly-warnings.txt"
```

Ne lancer `-thin` que pour les architectures listées. Pour un Mach-O déjà thin, copier simplement le fichier de travail. Un exécutable arm64 se **désassemble** sur un hôte x86_64 : aucune émulation n'est nécessaire.

Les dumps LLVM ci-dessus ont été exécutés sur le binaire réel. Le désassemblage complet ARM64 produit aussi des avertissements `invalid instruction encoding` : le traiter comme partiel et vérifier les fonctions utiles, sans supposer que toutes les zones linéairement parcourues sont du code valide. Ces options sont celles de [llvm-objdump](https://llvm.org/docs/CommandGuide/llvm-objdump.html). Elles remplacent l'essentiel des usages `otool -l`, `-L`, `-ov`, `-tvV`. Pour un vrai `otool` Linux, [cctools-port](https://github.com/tpoechtrager/cctools-port) porte les cctools Apple ; osxcross l'utilise dans une chaîne de compilation plus large. Installer tout osxcross et un SDK Apple est superflu pour ce travail. La compilation de cctools-port n'a pas été testée ici.

### radare2

[radare2](https://github.com/radareorg/radare2) prend en charge Mach-O, x86_64 et ARM64. Utiliser les slices explicites pour éviter une sélection d'architecture implicite.

```bash
rabin2 -I "$THIN" > "$OUT/macho/info.txt"
rabin2 -S "$THIN" > "$OUT/macho/r2-sections.txt"
rabin2 -l "$THIN" > "$OUT/macho/r2-libraries.txt"
rabin2 -c "$THIN" > "$OUT/macho/classes.txt"
rabin2 -s "$THIN" > "$OUT/macho/r2-symbols.txt"
rabin2 -zz "$THIN" > "$OUT/macho/strings.txt"
rg -i 'animation|timing|duration|spring|damping|bezier|particle|metal|shader' \
  "$OUT/macho/strings.txt" > "$OUT/macho/animation-candidates.txt" || true
r2 -A "$THIN"
```

Dans la session interactive :

```text
afl                  # fonctions
ic                   # classes reconnues
iz                   # chaînes des sections reconnues
izz                  # recherche plus large des chaînes
afl~anim             # filtre de noms
axt @ <adresse>      # références vers une adresse de chaîne/sélecteur/fonction
s <adresse>          # sélection d'une fonction
pdf                  # désassemblage de cette fonction
q
```

Ne pas ajouter `-q` à une commande censée rester interactive. Pour un batch : `r2 -q -c 'aaa;afl;q' "$THIN"`. `pdf` désassemble ; ce n'est pas un décompilateur de haut niveau. Ne pas masquer stderr pendant l'analyse réelle : conserver les avertissements concernant relocations et fixups. Le désassemblage du point d'entrée de la slice réelle a fonctionné avec `r2 -q -c 's entry0;pd 8;q' "$THIN"`. En revanche, la détection automatique des fonctions de nos petits objets `.o` est restée vide avec cette version : le succès de `rabin2 -I` ne prouve pas celui de l'analyse de fonctions.

### Classes ObjC, modules Swift et limites des dumps

`rabin2 -c` peut fournir une vue des classes ; **dans cet essai, radare2 6.0.7 a renvoyé une liste vide sur la slice ARM64 réelle**. Ne pas en déduire une absence de classes. `llvm-objdump --objc-meta-data` a produit 113 730 lignes sur le même fichier et constitue le repli vérifié. Chercher `__objc_classlist`, `__objc_catlist`, `__objc_classname`, `__objc_methname`, `__objc_selrefs`, puis reconstruire classe → superclasse → méthodes → fichier propriétaire. Pour Swift, examiner `__swift5_types`, `__swift5_proto`, `__swift5_fieldmd` et les symboles `$s…`. Une table de symboles supprimée n'implique pas que toutes les métadonnées runtime aient disparu.

[Class-dump original](https://github.com/nygard/class-dump) et [dsdump](https://github.com/DerekSelander/dsdump) sont des projets macOS/Xcode, pas des paquets Linux immédiatement exécutables. Une compilation croisée **vers macOS** produit encore un Mach-O nécessitant le runtime Apple. Wine ne résout rien ; un port GNUstep demanderait un vrai travail et n'est pas validé ici. Les vieux forks Linux de class-dump ne constituent pas une garantie de prise en charge du Swift et des fixups modernes. Utiliser LLVM/radare2/Ghidra pour la procédure Linux.

## 6. Ghidra : import et décompilation sur Linux

La distribution officielle **12.2** testée exige un **JDK 25** (pas `default-jre` choisi à l'aveugle). Vérifier `Ghidra/application.properties` et le [guide de cette version](https://github.com/NationalSecurityAgency/ghidra/blob/Ghidra_12.2_build/GhidraDocs/GettingStarted.md).

```bash
curl -fL \
  'https://github.com/NationalSecurityAgency/ghidra/releases/download/Ghidra_12.2_build/ghidra_12.2_PUBLIC_20261016.zip' \
  -o "$TOOLS/ghidra.zip"
(cd "$TOOLS" && echo '2c2cd776db3c1f6a097ba418922378ac3649cadd5e844a6f5f088ae628a7be67  ghidra.zip' | sha256sum -c -)
unzip -q "$TOOLS/ghidra.zip" -d "$TOOLS"
export GHIDRA="$TOOLS/ghidra_12.2_PUBLIC"
export JAVA_HOME=/usr/lib/jvm/java-25-openjdk-amd64
mkdir -p "$OUT/ghidra-projects" "$WORK/java-tmp"
# TMPDIR seul ne change pas nécessairement java.io.tmpdir.
export _JAVA_OPTIONS="-Djava.io.tmpdir=$WORK/java-tmp"
timeout --signal=TERM --kill-after=30s 15m \
  "$GHIDRA/support/analyzeHeadless" "$OUT/ghidra-projects" cmm-arm64 \
  -import "$THIN" -analysisTimeoutPerFile 600 -max-cpu 2 \
  > "$OUT/ghidra-arm64.log" 2>&1
```

L'import d'une slice est le chemin reproductible recommandé. Pour un fat binary, l'interface graphique permet de sélectionner l'architecture ; un essai sur le vrai fat avec `-processor x86:LE:64:default` a importé le binaire, mais a sélectionné une convention `windows` inadaptée. Pour un import fat x86_64, préciser aussi `-cspec gcc` et vérifier la ligne `Using Language/Compiler`, ou préférer la slice sans forcer le processeur. Ne pas considérer les deux architectures analysées après un import unique. Ne pas écraser automatiquement un ancien projet : choisir un nom distinct par build et architecture.

Dans CodeBrowser, examiner le pseudocode, les appels `objc_msgSend`, les sélecteurs et les références aux ressources ; importer séparément les frameworks pertinents. Les analyseurs ObjC et Swift améliorent l'annotation, sans reconstituer fidèlement les sources. Les types des frameworks Apple peuvent manquer sur Linux. Le démanglage Swift peut demander `swift-demangle` d'une distribution officielle Swift pour Linux ; ce complément n'a pas été installé/testé ici. Les noms décodés ne suffisent pas à reconstruire toutes les classes génériques, extensions, witness tables et méthodes optimisées.

Consulter le journal : un import réussi, une analyse terminée et une décompilation correcte sont trois validations différentes. Une limite de temps atteinte ou un analyseur en erreur doit être consigné, même si Ghidra sauvegarde le projet. Le garde-fou externe `timeout` borne aussi les phases non couvertes par `-analysisTimeoutPerFile` ; son code 124 signale une interruption, pas un succès. Après une interruption forcée, vérifier la sauvegarde avant de réutiliser le projet.

## 7. Retrouver les timings et les courbes

`strings` repère des **indices**, pas les nombres flottants compilés. Pour chaque animation candidate :

1. Repérer `setDuration:`, `setBeginTime:`, `setTimingFunction:`, `functionWithControlPoints::::`, `setDamping:`, `setStiffness:`, `setMass:`, `setInitialVelocity:`, `addAnimation:forKey:` et les API `NSAnimationContext`/`NSView animator`.
2. Suivre les références jusqu'à l'appelant, puis les valeurs des arguments. ARM64 utilise notamment `s0…`/`d0…` pour les flottants ; x86_64 utilise `xmm0…`. Tenir compte de la signature et de l'ABI, pas seulement d'un numéro de registre supposé.
3. Remonter les chargements depuis `__const`/`__literal4`/`__literal8`, les immédiats, calculs et paramètres. Décoder en IEEE-754 avec la bonne taille et l'endianness. Distinguer une constante de durée d'un coefficient de couleur ou d'une coordonnée.
4. Pour une Bézier cubique, relever les deux points de contrôle, donc quatre nombres ; une fonction nommée `easeInEaseOut` est une référence à une courbe système, pas forcément quatre constantes locales. Pour un ressort, relever masse, raideur, amortissement et vitesse initiale, ainsi que l'API qui les interprète.
5. Reconstituer les groupes, `beginTime`, `timeOffset`, `speed`, répétitions, transactions, callbacks et branches. Une durée locale ne donne pas seule la durée visible de la chorégraphie.

Conserver un tableau : **build/hash, fichier relatif, architecture, fonction/adresse, API, valeur/unité, conditions, preuve, confiance**. Valeur propagée jusqu'à un setter = preuve statique ; simple constante voisine = hypothèse. Les paramètres dépendant de l'état, les animations implicites et les rendus GPU nécessitent ensuite une validation visuelle/dynamique, hors de cette procédure Linux statique.

## 8. Metal : extraction conditionnelle, pas promesse de sources MSL

Chercher récursivement `default.metallib`, les autres `.metallib`, `.air` et `.metal`, en particulier dans `Contents/Resources`, les frameworks et leurs bundles. `default.metallib` est un nom conventionnel ; `.air` est généralement un intermédiaire de compilation, pas nécessairement livré. [API Metal de bibliothèque par défaut](https://developer.apple.com/documentation/metal/mtldevice/makedefaultlibrary()).

Aucun `.metallib`/`.air` n'a été trouvé dans le build étudié. Si la recherche reste vide : examiner les imports et chaînes `newLibraryWithSource:options:error:`, `newLibraryWithData:error:`, `newDefaultLibrary`, ainsi que les signatures `MTLB` et bitcode dans les fichiers. Une signature trouvée dans une zone arbitraire est seulement un candidat : valider taille et structure avant extraction. Les shaders du compositeur système ne se trouvent pas forcément dans le bundle de l'app.

### Chaîne minimale testable sur Linux

[MetalShaderTools](https://github.com/zhuowei/MetalShaderTools) contient un petit extracteur Python et un échantillon de `.metallib`. L'extracteur n'utilise pas `requests`, ne prend **pas de dossier de sortie en second argument** et écrit les `out_*.air` dans le répertoire courant. Son parseur ancien suppose une disposition particulière du conteneur ; il n'est pas universel.

```bash
git clone https://github.com/zhuowei/MetalShaderTools "$TOOLS/MetalShaderTools"
git -C "$TOOLS/MetalShaderTools" checkout 820e4301bc85c472bf5c44ebf2c8660fec0d0f70
mkdir -p "$OUT/metal-sample"
(cd "$OUT/metal-sample" && \
  python3 "$TOOLS/MetalShaderTools/unmetallib.py" \
    "$TOOLS/MetalShaderTools/sampleshader/MyLibrary.metallib")
for air in "$OUT/metal-sample/"*.air; do
  llvm-dis "$air" -o "${air%.air}.ll"
done
```

**Essai effectif :** deux modules AIR extraits (vertex 2 800 octets et fragment 2 240 octets), tous deux désassemblés par LLVM 21.1.8. Ce test porte sur l'échantillon public, pas sur CleanMyMac.

Pour les bibliothèques du bundle, une sortie par chemin relatif évite d'écraser les nombreux `default.metallib` :

```bash
while IFS= read -r -d '' lib; do
  rel="${lib#"$APP"/}"
  dest="$OUT/metal/$rel"
  mkdir -p "$dest"
  (cd "$dest" && python3 "$TOOLS/MetalShaderTools/unmetallib.py" "$lib") \
    > "$dest/extraction.log" 2>&1 || continue
  while IFS= read -r -d '' air; do
    llvm-dis "$air" -o "${air%.air}.ll" 2> "$air.llvm-dis.log" || true
  done < <(find "$dest" -type f -name '*.air' -print0)
done < <(find "$APP" -type f -name '*.metallib' -print0)
```

L'AIR est une variante du bitcode LLVM avec des intrinsèques et métadonnées Apple. Une version récente de `llvm-dis` peut lire certains AIR anciens, mais des attributs, versions de bitcode ou formats GPU incompatibles peuvent bloquer. Le succès sur l'échantillon ne prouve pas la compatibilité avec tout Metal récent. Ne pas renommer un fichier en `.bc` en espérant réparer son format.

Il existe aussi des outils nommés `metallib-dis`, notamment dans l'écosystème [Metal.jl](https://metal.juliagpu.org/stable/developers/hacking/) et les toolchains associées. Ce nom n'est **pas** une commande fournie par le paquet Ubuntu `llvm`. Leur compatibilité Linux et le format exact accepté doivent être validés version par version ; ils ne sont pas un prérequis éprouvé de ce guide.

L'IR lisible permet d'étudier entrées, textures, samplers, opérations, coordonnées et constantes. Relever les fonctions `air.*`, les lectures de textures, boucles de convolution et mélanges, puis relier les paramètres aux buffers/uniformes construits côté CPU. Les noms `blur`/`glow`/`noise` ne constituent pas à eux seuls une preuve d'effet. Il n'existe pas ici de reconstruction garantie du MSL original ni de rendu Metal sur Linux.

## 9. Core Animation : plist, NIB et objets construits par le code

Il n'existe pas de fichier universel « animations Core Animation ». Les layers peuvent être créés par le code, configurés dans des nibs, stockés dans une archive ou fournis par un framework. Les arbres model/presentation/render décrits par [Apple](https://developer.apple.com/library/archive/documentation/Cocoa/Conceptual/CoreAnimation_guide/CoreAnimationBasics/CoreAnimationBasics.html) sont des objets runtime ; l'arbre de rendu privé n'est pas automatiquement sérialisé dans l'application. Les [nibs peuvent activer le support des layers](https://developer.apple.com/library/archive/documentation/Cocoa/Conceptual/CoreAnimation_guide/SettingUpLayerObjects/SettingUpLayerObjects.html).

### Plists XML/binaires et NSKeyedArchiver

Utiliser [plistlib](https://docs.python.org/3/library/plistlib.html), présent dans Python. Un outil Linux nommé `plutil` n'a pas nécessairement les mêmes fonctions que celui d'Apple. Préférer un dump qui conserve `UID` et les octets :

```bash
python3 - "$APP" "$OUT/plists.txt" <<'PY'
import os, pathlib, plistlib, pprint, re, sys
root = pathlib.Path(sys.argv[1])
with open(sys.argv[2], 'w', encoding='utf-8') as out:
    for base, dirs, names in os.walk(root, followlinks=False):
        for name in sorted(names):
            p = pathlib.Path(base) / name
            if p.is_symlink() or p.suffix.lower() not in {'.plist', '.stringsdict', '.nib', '.caar'}:
                continue
            out.write('\nFILE ' + str(p.relative_to(root)) + '\n')
            try:
                data = p.read_bytes()
                if data.startswith((b'\xff\xfe', b'\xfe\xff')):
                    text = data.decode('utf-16')
                    # Normaliser uniquement la vue en mémoire, jamais l'original.
                    text = re.sub(r'encoding="[^"]*"', 'encoding="utf-8"', text, count=1)
                    data = text.encode('utf-8')
                obj = plistlib.loads(data)
                out.write(pprint.pformat(obj, sort_dicts=False) + '\n')
            except Exception as e:
                out.write(f'NON_LU {type(e).__name__}: {e}\n')
PY
rg -in 'duration|timing|damping|stiffness|delay|CAMediaTimingFunction|CALayer' "$OUT/plists.txt" || true
```

**Essai :** les 103 plists sont lisibles. Les 181 `.stringsdict` du bundle ont un BOM UTF-16 mais déclarent UTF-8 dans leur XML ; le bloc normalise cette incohérence en mémoire. Les 289 NIB doivent passer par le parseur ci-dessous.

Dans un `NSKeyedArchiver`, `$top` contient les racines, `$objects` les objets, et les `UID(n)` indexent cette table ; `$class` mène aux descriptions de classes. Suivre ces références avec détection des cycles pour reconstruire les relations. `plistlib` décode le conteneur, **pas** les classes Cocoa ni leurs méthodes. Une conversion JSON naïve ou XML peut perdre/échouer sur les UID.

### NIBArchive : voie nécessaire pour ce build

Un `.nib` peut être un fichier ou un dossier contenant `keyedobjects-*.nib`. Un `.xib` non compilé est du XML, mais n'est généralement pas livré. Un fichier commençant par `NIBArchive` n'est pas un plist. L'outil Apple `ibtool` n'est pas disponible nativement dans cette procédure Linux.

```bash
python3 -m venv "$TOOLS/nib-venv"
"$TOOLS/nib-venv/bin/pip" install nibarchive==1.1.0
"$TOOLS/nib-venv/bin/python" -m nibarchive dump-json --help
"$TOOLS/nib-venv/bin/python" -m nibarchive dump-json \
  -o "$OUT/ScanProgressViewController.json" \
  "$APP/Contents/Resources/ScanProgressViewController.nib"
```

La conversion ci-dessus a été testée ; le [parseur NIBArchive](https://pypi.org/project/nibarchive/) a aussi lu les 289 fichiers du bundle. Les objets, clés et références permettent de reconstruire la vue et les connexions. Les données binaires opaques restent à interpréter : garder les NIB originaux car l'export JSON du CLI remplace les octets non UTF-8. Les relations à des classes custom renvoient à leur implémentation Mach-O. `.caar`, `.sks`, `.scn` ou formats propriétaires éventuels doivent être identifiés par leur contenu ; pas de lecteur Linux universel promis.

## 10. Ressources graphiques et Assets.car

Les PNG/PDF/SVG ordinaires se copient sans conversion. Conserver l'arborescence pour éviter les collisions et les liens de frameworks :

```bash
python3 - "$APP" "$OUT/loose-assets" <<'PY'
import os, pathlib, shutil, sys
root, dest = map(pathlib.Path, sys.argv[1:])
exts = {'.png', '.pdf', '.svg', '.jpg', '.jpeg', '.tiff', '.icns', '.ktx', '.astc', '.mp4'}
for base, dirs, names in os.walk(root, followlinks=False):
    for name in names:
        p = pathlib.Path(base) / name
        if p.is_symlink() or p.suffix.lower() not in exts:
            continue
        target = dest / p.relative_to(root)
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(p, target)
PY
```

Un `.car` est un catalogue compilé CoreUI/BOM avec renditions, métadonnées et codecs variés ; ce n'est pas un ZIP. `cartool`, AssetCatalogTinkerer et `assetutil` utilisent l'écosystème Apple et ne sont pas la voie Linux retenue ([AssetCatalogTinkerer](https://github.com/insidegui/AssetCatalogTinkerer)).

### carfile-go : compilation native, commandes corrigées

Le projet [carfile-go](https://github.com/devcxm/carfile-go) est écrit en Go et n'utilise pas CoreUI. Sa CLI prend directement un fichier : **pas de sous-commandes `list` ou `extract`**. Ne pas inventer le nom d'une archive « latest » ; construire la révision vérifiée :

```bash
git clone https://github.com/devcxm/carfile-go "$TOOLS/carfile-go"
git -C "$TOOLS/carfile-go" checkout fd018181f5efda6ef6fdd4f2d26c8085451e143c
(cd "$TOOLS/carfile-go" && go build -o "$TOOLS/carfile" ./cmd/carfile)
"$TOOLS/carfile" --help

while IFS= read -r -d '' car; do
  rel="${car#"$APP"/}"
  dest="$OUT/assets/$rel"
  mkdir -p "$dest"
  "$TOOLS/carfile" -f json -o "$dest/metadata" "$car" \
    > "$dest/metadata.log" 2>&1
  "$TOOLS/carfile" -f resources -o "$dest/resources" "$car" \
    > "$dest/resources.log" 2>&1
  "$TOOLS/carfile" -f raw -o "$dest/raw" "$car" \
    > "$dest/raw.log" 2>&1
done < <(find "$APP" -type f -name '*.car' -print0)
```

**Essai réel du catalogue principal :** compilation Go réussie et tests amont `go test ./...` réussis ; export JSON réussi ; mode `resources` : 1 234 fichiers annoncés, 619 groupes, `failed: 0` dans le manifeste ; mode `raw` : 216 fichiers, **1 143 entrées ignorées**. Ces comptes correspondent à des modes de représentation différents, pas à un pourcentage de récupération. Examiner les journaux et les manifestes, pas seulement le code de sortie. `resources` reconstitue les ressources logiques, `raw` conserve des payloads pouvant rester compressés, `json` décrit le catalogue. Le mode `png` est utile pour contrôler les bitmaps physiques ; il n'équivaut pas à une restitution de toutes les ressources logiques. La compatibilité avec chaque rendition n'est pas garantie par l'extraction réussie d'autres images. Une séquence d'images ou une texture extraite ne révèle pas son timing d'utilisation.

## 11. Reproduire les essais élémentaires sans SDK Apple

Pour vérifier l'outillage indépendamment du DMG, créer deux objets Mach-O à partir d'une source C sans en-tête système. Ces valeurs sont des **fixtures synthétiques**, pas des mesures CleanMyMac :

```bash
mkdir -p "$WORK/tests"
cat > "$WORK/tests/timing.c" <<'C'
double motion_duration(void) { return 0.375; }
double ease(double t) { return t*t*(3.0-2.0*t); }
C
clang -target x86_64-apple-macos11 -O1 -c "$WORK/tests/timing.c" -o "$WORK/tests/x86_64.o"
clang -target arm64-apple-macos11 -O1 -c "$WORK/tests/timing.c" -o "$WORK/tests/arm64.o"
llvm-lipo -create "$WORK/tests/x86_64.o" "$WORK/tests/arm64.o" -output "$WORK/tests/fat.o"
llvm-lipo -info "$WORK/tests/fat.o"
llvm-lipo "$WORK/tests/fat.o" -thin arm64 -output "$WORK/tests/thin.o"
cmp "$WORK/tests/arm64.o" "$WORK/tests/thin.o"
llvm-objdump --macho --disassemble "$WORK/tests/thin.o"
rabin2 -I "$WORK/tests/thin.o"
r2 -q -c 'aaa;afl;q' "$WORK/tests/thin.o"
```

**Résultat testé :** émission des deux objets, extraction `cmp` identique et désassemblage LLVM réussis. `rabin2 -I` identifie les deux architectures, mais `afl` reste vide sur ces objets avec radare2 6.0.7. Pour vérifier le moteur ARM64 indépendamment du loader, lire l'offset de `__text` dans `llvm-objdump --macho --private-headers` ; sur la fixture produite par Clang 21.1.8, il vaut 392 (0x188) :

```bash
r2 -n -a arm -b 64 -q -c 's 0x188;pd 8;q' "$WORK/tests/thin.o"
```

Ce dernier essai affiche notamment `fmov d0, 0.37500000`. L'offset n'est valable que pour cette fixture. Le test vérifie le désassemblage ; il ne teste pas l'édition de liens d'une application Cocoa ni son exécution.

## 12. Livraison de l'analyse ultérieure

Conserver hors dépôt : DMG, hash, version, inventaire, slices, logs, bases Ghidra, exports de classes, NIB/plist/CAR et éventuels AIR/IR. Dans le dépôt, ne livrer que les conclusions techniques et les propositions originales pour CleanPeak, avec provenance et niveau de confiance.

Pour chaque étape, noter **réussi / partiel / absent du bundle / incompatible / non testé**. L'absence de shaders ou d'un layer tree sérialisé est un résultat valide, pas une invitation à inventer leur contenu. Un guide qui fonctionne sur les échantillons ne remplace pas l'analyse détaillée des effets et chemins de code de l'application.

## 13. Journal des validations de cette mission

Environnement constaté : Ubuntu **26.04.1 LTS**, x86_64, Python 3.14 ; 7-Zip **26.00**, radare2 **6.0.7**, Clang/LLVM **21.1.8**, Go **1.26.8**, Ghidra **12.2**. Le paquet dmg2img est `1.6.7+git20201227.a3e4134-0.1build1`, bien que son bandeau affiche `1.6.5`.

| Test exécuté | Résultat et portée |
|---|---|
| DMG officiel → `7z x` | Réussi ; app 4.15.15, HFS+, aucun montage |
| `dmg2img` → `7z l` | Conversion et lecture de l'image brute réussies ; montage non testé |
| Fixtures Mach-O x86_64 et ARM64, fat et thin | Clang, llvm-lipo, comparaison binaire et désassemblage LLVM réussis |
| radare2 sur exécutable réel | Lecture du format et désassemblage du point d'entrée ; dump de classes ARM64 vide |
| LLVM sur exécutable réel | Load commands, bibliothèques, sections, symboles et ObjC lisibles ; désassemblage linéaire avec avertissements |
| AIR public → LLVM IR | Deux fonctions extraites et lues ; aucun AIR de CleanMyMac disponible à tester |
| Plists et stringsdict | 103 plists ; 181 stringsdict lus après normalisation en mémoire de l'encodage XML |
| NIBArchive | 289 fichiers parsés ; conversion JSON d'un NIB réel vérifiée |
| Catalogue CAR principal | JSON, ressources et raw exécutés ; manifeste ressources : zéro échec déclaré |
| carfile-go | Construction native et `go test ./...` réussis |
| Copie des ressources ordinaires | Bloc Python exécuté sur le bundle réel |
| Ghidra sur binaire réel ARM64 | Import et choix `AARCH64:LE:64:AppleSilicon:default` réussis ; analyse partielle, avertissements de lectures impossibles, timeout déclaré à 180 s ; base sauvegardée |
| Ghidra sur fixture ARM64 | Analyse et décompilation via API réussies ; types du pseudocode à corriger |
| Guide | Syntaxe de tous les blocs Bash vérifiée avec `bash -n` |

**Ghidra :** JDK Temurin **25.0.5.1+2** téléchargé uniquement dans l'atelier temporaire pour les tests ; l'installation APT initiale de Java 21 ne suffisait pas. Le guide prescrit directement `openjdk-25-jdk-headless` (disponibilité vérifiée par APT). L'import initial du fat a exposé deux pièges : convention x86 `windows` choisie en forçant seulement `-processor`, et quota `/tmp` épuisé malgré un projet dans `/var/tmp`. Le guide utilise une slice et déplace explicitement `java.io.tmpdir`.

La relance sur la slice réelle a éliminé les erreurs de quota, mais a répété des avertissements `Unable to read bytes` dans l'analyse de décompilation. Le journal final déclare `Analysis timed out at 180 seconds` (217 s de temps d'analyse comptabilisé), puis `Save succeeded` et `Import succeeded`. La base partielle est donc sauvegardée ; le processus a renvoyé 0 malgré l'analyse incomplète. Les éventuels problèmes de références/fixups doivent être étudiés fonction par fonction.

La fixture ARM64 a ensuite été importée, analysée et **réellement décompilée** via `DecompInterface.decompileFunction`. Le pseudocode contient `0x3fd8000000000000` (double 0,375), mais le prototype inféré est imparfait (`undefined1[16]`) : démonstration que même une décompilation réussie exige une correction des types.

Traces locales conservées hors dépôt : `/var/tmp/cmm-research/` (DMG, extraction, logs, Ghidra, exports et fixtures), et `/tmp/cmm-research/` (sources des deux petits outils, essais AIR et préparation du guide). Ces dossiers temporaires ne sont pas un archivage durable ; reprendre les chemins `WORK` du guide pour une campagne pérenne. Aucun asset propriétaire n'a été ajouté au dépôt.

Non testés : montage HFS+/APFS, Darling, cctools-port, anciens ports class-dump, outils alternatifs `metallib-dis`, démangleur Swift natif, rendu Metal et comportement dynamique de l'application. Aucun résultat de ces voies n'est présenté comme validé.
