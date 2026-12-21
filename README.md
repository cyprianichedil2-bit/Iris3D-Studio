# Iris3D-Studio

Configurateur de tirages d'art pour une boutique de photographie d'iris. Le client importe une ou deux photos, compose son œuvre, l'examine en micro-relief sous une lampe de galerie, puis la voit accrochée au mur, à l'échelle, avec son prix.

Tout se passe dans le navigateur. Les photos ne sont envoyées nulle part, ce qui compte ici : un iris est une donnée biométrique.

## Démarrer

Il faut Node 22.12 ou plus récent.

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # détection, composition, pigments, prix
npm run build    # site statique dans dist/
```

`dist/` utilise des chemins relatifs : il se dépose tel quel sur GitHub Pages, Netlify ou dans un sous-dossier. Aucun service payant, aucune clé d'API. Trois dépendances libres : Three.js, Vite et la police Poppins.

## Les trois vues

| Vue | Ce qu'elle montre |
|---|---|
| **Fidélité photo** | Les couleurs exactes de la photo, sans relief ni lampe |
| **Aperçu 3D interactif** | L'œuvre sur fond noir absolu, micro-relief et lumière rasante orientable, finition choisie |
| **Mise en scène galerie** | L'œuvre accrochée à 1,50 m du sol sur un mur charbon, à l'échelle réelle, avec cartel, banc et ombres portées |

Glisser tourne, la molette zoome vers le curseur. Au clavier : flèches, `+`, `-`, et `0` pour recentrer.

## Le configurateur

- **Iris** : iris 1, iris 2 ou duo diagonal. Une photo déposée remplace l'iris en cours ; deux photos forment un duo.
- **Photo de duo** : une photo contenant déjà deux iris est reconnue à l'import. « Photo duo » la garde telle quelle, « Duo diagonal » recompose les deux iris. Si elle n'est pas reconnue, « Importer une photo de duo » permet de la garder entière.
- **Format** : carré, rectangle (3:2) ou rond.
- **Taille** : 20, 30, 50, 80 ou 100 cm.
- **Finition** : papier mat, alu Dibond, acrylique, bloc acrylique, Light Box.
- **Cadre** : sans cadre, ou caisse américaine noire, chêne, blanc mat ou alu brossé.
- **Réglages fins** : relief, dispersion de particules, orientation de l'éclairage.
- **Prix** : de 49 € à 249 € selon la taille et la finition, plus le format et le cadre. Panier et commande sont simulés.
- **Exports** : image (3200 px de grand côté) et vidéo en orbite de 8 secondes.

## Architecture

```
index.html                structure de la page
src/
  main.js                 état de l'application, branchement du configurateur
  catalog.js              options et prix fictifs                              (pur)
  export.js               image et vidéo
  iris/
    detect.js             centre de la pupille, rayons pupille et iris         (pur)
    photo.js              décodage, recadrage, niveaux
  art/
    layout.js             place un ou deux iris selon le format                (pur)
    dust.js               génère le nuage de pigments                          (pur)
    relief.js             calcule le micro-relief sur la carte graphique
    artwork.js            réunit textures, plan imprimé et particules
    shaders/              GLSL : relief, œuvre, pigments, verre
  scene/
    viewer.js             caméra, éclairage, vues, rendu à la demande
    piece.js              supports, épaisseurs, chants, cadres
    gallery.js            mur, sol, plinthe, banc, cartel
    textures.js           chêne, enduit, béton : procéduraux, rien à télécharger
public/demo/              trois iris de synthèse
scripts/make_demos.py     générateur de ces images (Python, optionnel)
test/                     tests des modules purs, avec `node --test`
```

### Choix de rendu

**La photo donne la couleur, le relief la module.** L'œuvre a son propre shader, sans courbe de tons. L'éclairage y est un rapport entre la surface inclinée et la surface plate : une zone plate garde sa teinte d'origine, à la chute de lumière du spot près. C'est ce qui évite l'aspect plastique et les couleurs saturées.

**Le relief vient de la lumière de la photo.** Deux passes graphiques comparent la luminance à plusieurs échelles, avec un filtre orienté dans le sens des fibres. On stocke des pentes, pas des normales : leur moyenne reste juste de loin, donc rien ne scintille. Aucune géométrie n'est déformée ; les fibres se font de l'ombre par un court lancer de rayons.

**Les pigments naissent des iris.** Chaque grain part du bord d'un iris, prend la couleur de cet iris à cet angle, puis dérive dans un champ de tourbillons vers les deux coins vides. Le réglage de dispersion est appliqué par la carte graphique, sans recalcul.

**L'acrylique ne floute pas l'image.** La face avant n'ajoute que des reflets, calculés analytiquement pour rester nets. Seuls les chants polis utilisent la vraie transmission, qui y fait apparaître l'image réfractée.

**Netteté.** Texture jusqu'à 4096 px, filtrage anisotrope maximal, espace sRGB, densité de pixels de l'écran prise en compte jusqu'à 2.

**Performance.** L'image n'est recalculée que si quelque chose change. Mesuré à 60 images par seconde dans les vues 3D et galerie sur une puce graphique intégrée (Adreno X1-45). Changer de format ou d'iris prend environ 0,4 s, le temps de régénérer 150 000 grains.

## Limites

Une photo seule ne contient pas la profondeur. **Le relief est une interprétation esthétique, pas une mesure.**

- **Clair = haut, sombre = creux.** C'est souvent vrai pour les fibres et les cryptes, faux pour une tache de pigment.
- **Séparer un duo déjà monté** demande une reconstitution là où les iris se touchent : la partie cachée et la bordure rongée par la poussière sont remplacées par le secteur opposé du même iris. C'est plausible, pas authentique.
- **Les reflets dans l'iris** (fenêtre, anneau lumineux) restent visibles. Seule la pupille est nettoyée.
- **La netteté dépend de la photo.** Pour un tirage de 80 ou 100 cm, visez un iris d'au moins 3000 px de diamètre.
- **La détection suppose une pupille sombre, à peu près ronde et entière.** Cils et paupière tombante ne sont pas retirés : une vraie photo doit être détourée au studio, ou recentrée à la main.
- **Finitions, reflets et ombres sont des simulations.** Le tirage livré est plat, et l'écran n'est pas une épreuve couleur.
- **Aucun usage médical ou d'identification.**
- Les photos HEIC d'iPhone ne s'ouvrent que dans Safari. WebGL 2 est requis.

## Avant une mise en production

- **Prix, panier et commande sont fictifs** et disparaissent au rechargement. Les prix se modifient dans `src/catalog.js`.
- **L'export est une image d'aperçu**, pas un fichier d'impression.
- La vidéo est enregistrée en temps réel : l'onglet doit rester visible.

## Feuille de route

1. Valider la détection et le rendu sur un lot de vraies photos, avec accord écrit des clients.
2. Exporter un fichier d'impression : 300 ppp, profil colorimétrique, fonds perdus.
3. Relier le panier à un vrai paiement.
4. Ajouter des compositions à trois iris et plus (famille).
5. Essayer l'œuvre sur une photo du mur du client, puis en réalité augmentée.
