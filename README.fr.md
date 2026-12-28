# backsAIde Home (bêta)

Des notes sur ton propre ordinateur : de simples fichiers Markdown dans un dossier de ton choix, sans compte et sans serveur.

[Deutsch](README.md) · [English](README.en.md) · **Français** · [Español](README.es.md)

> **Ceci est une bêta.** Beaucoup de choses ont été vérifiées, mais pas tout sur chaque ordinateur. Garde une sauvegarde de tes notes. [Ce qui a été testé et ce qui ne l’a pas été](#ce-qui-a-été-testé)

**Télécharger :** [Releases](https://github.com/backsAIde/backsAIde-Home/releases) · **Page :** [backsaide.github.io/backsAIde-Home](https://backsaide.github.io/backsAIde-Home/fr/) · **Manuel (anglais, allemand) :** [PDF dans la release](https://github.com/backsAIde/backsAIde-Home/releases)

## Ce que fait le programme

- **Écrire et retrouver des notes :** Markdown avec aperçu en direct, `[[liens]]`, étiquettes, modèles, notes du jour, notes de bas de page, plan et graphe. « / » ouvre un menu d’insertion pendant l’écriture. Images, sons, films et PDF s’affichent dans la note. Ctrl K cherche dans toutes les notes et trouve chaque fonction.
- **Voir les liens :** Une arborescence que tu affiches et masques à côté de la note. Un aperçu quand la souris reste sur un lien. Sous chaque note, tu vois où elle mène, ce qui y renvoie et où son nom apparaît sans lien. Une section peut devenir une note à part, deux notes peuvent fusionner. Les nouvelles fonctions ont leur propre interrupteur sous Réglages, Modules.
- **Ranger :** plusieurs espaces comme « Privé » ou « Recettes », chacun avec son nom, sa couleur et son dossier. Les mots-clés apparaissent d’eux-mêmes, sans modifier tes notes.
- **Planifier :** tâches avec dates et rappels, calendrier, tableaux avec cartes, notes rapides depuis n’importe quel programme.
- **Trouver du texte dans les images et les PDF**, sur ton ordinateur.
- **Canevas et dessin :** disposer librement cartes, notes et croquis, au format ouvert JSON Canvas.
- **Collecter des pages web** comme notes, par l’adresse ou avec l’extension pour Chrome et Edge.
- **Sauvegarder** sur une clé, un disque ou un NAS, automatiquement et chiffré si tu veux. Une note ou tout revient octet pour octet.
- **E-mail** par IMAP et SMTP ; un mail devient une note en un clic.
- **Agents d’IA :** Claude Code, OpenAI Codex, Gemini (Google Antigravity), GitHub Copilot CLI ou un modèle sur ton ordinateur travaillent avec tes notes. Les modifications attendent ton clic, sauf si tu en décides autrement.
- **Importer** depuis Obsidian, Evernote, Joplin, Google Keep, HTML et ZIP. La source reste intacte.

Le programme parle allemand, anglais, français et espagnol.

## Installer

| Système | Fichier | Comment |
| --- | --- | --- |
| Windows 10/11, x64 | `backsAIde-Home-Setup-<version>.exe` | Le lancer. Aucun administrateur nécessaire. |
| Linux, x64 | `…-Linux-amd64.deb` | `sudo apt install ./<fichier>` sous Ubuntu, Debian et dérivés |
| Linux, x64 | `…-Linux-x86_64.AppImage` | Le rendre exécutable et le lancer |
| macOS, puce Apple ou Intel | `…-Mac-arm64.dmg` ou `…-Mac-x64.dmg` | Le glisser dans Applications, voir ci-dessous |

**Les paquets ne sont pas encore signés avec un certificat acheté.** Compare d’abord la somme de contrôle avec `SHA256SUMS.txt`.

- **Windows** affiche « Windows a protégé votre ordinateur ». Si la somme correspond, choisis « Informations complémentaires » puis « Exécuter quand même ». Si Smart App Control est activé, Windows ne lance pas du tout le programme.
- **macOS** refuse le premier lancement. Ouvre Réglages Système, Confidentialité et sécurité, descends et choisis « Ouvrir quand même ».

### La saisie vocale s’installe séparément

La dictée et les commandes vocales ne font pas partie du paquet. Si tu les veux, installe toi-même l’un des deux :

- le module « Note vocale » dans Réglages, Modules (environ 405 Mo, Windows et Linux ; tout reste sur ton ordinateur), ou
- ton propre programme de dictée, par exemple Wispr Flow ou la dictée de macOS.

## Ce qui a été testé

| | Windows | Linux | macOS |
| --- | --- | --- | --- |
| Tests automatiques et parcours du programme | oui | oui, sur un ordinateur de test | oui, sur un ordinateur de test |
| Installation et lancement | oui | oui, sur un ordinateur de test | oui, sur un ordinateur de test |
| Usage quotidien par des personnes | un peu | non | non |

Pas encore testé : stylet et écran tactile, de nombreux NAS, lecteurs d’écran, très vieux ordinateurs et connexion à chaque fournisseur d’IA. [Signale](https://github.com/backsAIde/backsAIde-Home/issues) ce qui ne marche pas.

## Confidentialité et sécurité

**Tel qu’il est livré, backsAIde Home n’accède pas à Internet, seulement à ta demande.** Pas de compte, pas de télémétrie. Il cherche une nouvelle version seulement quand tu cliques, ou une fois par jour si tu l’actives. Des connexions n’ont lieu que pour ce que tu actives ou cliques ; [PRIVACY.md](PRIVACY.md) (anglais) et la [page](https://backsaide.github.io/backsAIde-Home/fr/#privacy) les énumèrent. Ce que lit un agent d’IA va à son fournisseur. Signale les failles en privé, voir [SECURITY.md](SECURITY.md).

## Le compiler soi-même

Node.js 22.13 ou plus récent :

```
npm install
npm run check
npm run installer
```

## Licence

Logiciel libre sous [GNU AGPL 3.0 ou ultérieure](LICENSE.txt), © 2026 Timo Kaepplinger. Sans garantie, dans la mesure permise par la loi. Origine des parties reprises : [HERKUNFT.md](HERKUNFT.md).

Obsidian, Evernote, Joplin, Windows, macOS, Claude, Codex, ChatGPT, Gemini, Antigravity, Wispr Flow, GitHub Copilot, Cursor, LM Studio et Ollama sont des marques de leurs propriétaires. backsAIde Home n’a aucun lien avec eux.
