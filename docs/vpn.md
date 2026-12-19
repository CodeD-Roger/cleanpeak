# VPN installé et Protection

Le sous-menu de Protection donne accès au tableau de bord, au détecteur, à la protection du système,
au coach et au VPN. Il se replie hors de Protection. Aucun lien supplémentaire sur l’accueil général.
Les captures avant/après, les quatre tailles de fenêtre et le rail sont dans `e2e-out/vpn/`.

## Contrat

Le fournisseur se mémorise localement. Les emplacements proviennent d'une lecture du programme officiel.
Leur identifiant est revalidé avant la commande. Aucun chemin, mot de passe, compte ni clé ne traverse
l'IPC. Les exécutables sont recherchés sous Program Files, Applications, `/usr/bin` et `/opt`, avec
vérification du chemin canonique. Le registre Uninstall sert aussi à détecter une installation et à
retrouver son exécutable au nom fermé, uniquement sous Program Files. Aucun PATH ni shell.

Les six commandes sont déclarées dans build.rs et la capacité default, jamais dans menu.json.
Une réussite de la commande de connexion n'est pas une preuve de connexion. Le moteur relit l'état.
Une sortie inconnue reste inconnue. Le minuteur mesure la durée depuis la première observation continue,
et se réinitialise après une interruption de lecture de plus de huit secondes. L'application ne mesure
ni l'IP publique ni la géolocalisation et ne promet donc pas que tout le trafic est masqué.

L'emplacement par défaut utilise le choix optimal documenté pour ExpressVPN (connect smart), IVPN
(connect -fastest) et Windscribe (connect best). Pour les autres, il conserve celui du fournisseur et
porte le nom « Emplacement de l’application ». Les charges, drapeaux et villes absents de la réponse ne sont
pas inventés. Le sélecteur Windscribe reste dans son application graphique, car sa commande locations
ouvre cette fenêtre au lieu de renvoyer une liste. Une connexion existante doit être arrêtée avant de
changer d'emplacement dans CleanMyMac. Le fournisseur assure lui-même les permissions système.

## Matrice et sources officielles consultées le 19 décembre 2026

P signifie que l'adaptateur pilote la CLI officielle lorsqu'elle est installée. D signifie détection
et ouverture du client graphique reconnu. Une installation introuvable est toujours « Non installé ».
Un programme trouvé uniquement dans le registre est détecté, avec ouverture désactivée si l'exécutable
n'a pas pu être validé. Cette matrice décrit les adaptateurs, sans prétendre avoir testé des comptes payants.

| Fournisseur | Windows | macOS | Linux | Commandes et documentation |
| --- | --- | --- | --- | --- |
| Mullvad | P | P | P | [CLI officielle](https://mullvad.net/en/help/how-use-mullvad-cli), connect, disconnect, status, relay list, relay set location pays ville |
| Proton VPN | D | D | P | [CLI Linux](https://protonvpn.com/support/use-linux-cli), connect --country, disconnect. [Code officiel stable](https://github.com/ProtonVPN/proton-vpn-cli/tree/stable/proton/vpn/cli/commands), status, countries list, cities list et connect --country --city. [Client macOS](https://protonvpn.com/support/protonvpn-mac-vpn-application) |
| NordVPN | D | D | P | [Windows](https://support.nordvpn.com/hc/en-us/articles/19919384880145-Connect-to-NordVPN-Windows-with-Command-Prompt), -c/-d existent mais pas d'état documenté exploité ici. [Linux](https://support.nordvpn.com/hc/en-us/articles/20196094470929-How-to-install-the-NordVPN-app-on-Linux-distributions), connect, disconnect, status, countries, cities pays et connect pays ville, confirmés dans le [code officiel](https://github.com/NordSecurity/nordvpn-linux/tree/main/cli) |
| CyberGhost | D | D | D | [FAQ CLI Linux](https://support.cyberghostvpn.com/hc/en-us/articles/360020835894-CyberGhost-VPN-CLI-App-Linux-FAQ), --status, --traffic --country-code, --connect, --disconnect documentés. Pilotage non intégré car les mutations exigent root. [Plateformes](https://support.cyberghostvpn.com/hc/en-us/articles/213898525-What-Devices-and-Platforms-Do-You-Support) |
| Surfshark | D | D | D | [Présentation officielle des capacités CLI](https://surfshark.com/blog/surfshark-vs-pia), absence d'automatisation équivalente à piactl. [Application Linux](https://support.surfshark.com/hc/en-us/articles/360021674059-How-to-fix-unable-to-connect-issues-on-Linux) |
| ExpressVPN | P | P | P | [Windows](https://www.expressvpn.com/support/vpn-setup/how-to-use-expressvpn-cli-windows/), [macOS](https://www.expressvpn.com/support/vpn-setup/app-for-macos-cli/), [Linux](https://www.expressvpn.com/support/vpn-setup/app-for-linux-cli/). expressvpnctl connect, disconnect, status, get regions. GUI ou mode arrière-plan configuré par l'utilisateur requis, droits administrateur selon version |
| Private Internet Access | P | P | P | [CLI officielle](https://helpdesk.privateinternetaccess.com/hc/en-us/articles/46815372532123-PIA-Desktop-Command-Line-Interface), piactl connect, disconnect, get connectionstate, get regions, set region |
| Windscribe | P | P | P | [Documentation du dépôt officiel](https://github.com/Windscribe/Desktop-App/blob/master/skills/windscribe-cli/SKILL.md), windscribe-cli connect, disconnect, status. La sélection des emplacements reste dans le client |
| IVPN | P | P | P | [Code CLI officiel](https://github.com/ivpn/desktop-app/tree/master/cli/commands), ivpn status, servers, connect emplacement, connect -fastest, disconnect |
| WireGuard | D | D | D, profils via NetworkManager | [Windows entreprise](https://git.zx2c4.com/wireguard-windows/about/docs/enterprise.md). installtunnelservice exige une configuration et des privilèges, non utilisé. L'état d'un service seul ne certifie pas une connexion à un pair |
| OpenVPN | D | D | D, profils via NetworkManager | [OpenVPN GUI officiel](https://github.com/OpenVPN/openvpn-gui), commande connect/déconnexion disponible, lecture fiable de l'état non intégrée |
| VPN du système | P si profil VPN | P si profil VPN | P si profil VPN/WireGuard | [RAS](https://learn.microsoft.com/en-us/windows/win32/api/ras/nf-ras-rasenumentriesw), [état RAS](https://learn.microsoft.com/en-us/windows/win32/api/ras/nf-ras-rasgetconnectstatusw), [rasdial](https://learn.microsoft.com/en-us/previous-versions/windows/it-pro/windows-server-2012-r2-and-2012/ff859533(v=ws.11)), [scutil Apple](https://github.com/apple-oss-distributions/configd/blob/main/scutil.tproj/nc.c), [nmcli](https://www.networkmanager.dev/docs/api/latest/nmcli.html) |

## Vérification et limites

Tests purs des états, des listes, des identifiants périmés et des chemins hors installation. Tests démo
avec refus de toutes les actions. Bout en bout natif Windows/Linux avec inventaire enregistré, refus
des fournisseurs et emplacements inconnus, contrôle des boutons et accès direct depuis le sous-menu.
Aucune commande VPN exécutée sur la machine de développement.

Pas de cycle réel avec un fournisseur payant testé en CI. Aucun outil VPN supplémentaire n'y est installé.
Un tunnel WireGuard sans pair ne permettrait pas de vérifier une connexion à un fournisseur ni le
masquage du trafic. Restent les essais manuels avec comptes existants, les formats de sortie selon version,
les installations atypiques et le pilotage élevé de CyberGhost. macOS n'a pas de runner de test dans ce run.
