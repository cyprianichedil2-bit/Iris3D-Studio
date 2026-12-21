# Iris3D-Studio

Une boutique de photographie d'iris offre la photo numérique et vend les tirages. Cette application web aide à passer de l'une aux autres : le client importe sa photo, la voit en relief sous une lumière rasante, puis l'essaie encadrée sur un mur avec un prix estimé.

Tout se passe dans le navigateur. La photo n'est envoyée nulle part, ce qui compte ici : un iris est une donnée biométrique.

## Démarrer

Il faut Node 22.12 ou plus récent.

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # détection, relief, prix
npm run build    # site statique dans dist/
```

`dist/` utilise des chemins relatifs : il se dépose tel quel sur GitHub Pages, Netlify ou dans un sous-dossier. Aucun service payant ni clé d'API.

## Fonctionnalités

| | Aperçu gratuit | Premium (démo) |
|---|---|---|
| Filigrane | oui | non |
| Rotation | environ ±23° | libre (limitée par le mur en mise en scène) |
| Zoom | ±15 % | large |
| Image PNG | 1080 px, avec filigrane | 2160 px |
| Vidéo en orbite, 6 s | non | MP4 ou WebM selon le navigateur |
| Mise en scène, prix, panier | oui | oui |

- **Import** par glisser-déposer, sélecteur de fichier ou « Charger un exemple ».
- **Centrage** automatique, corrigeable d'un clic sur la pupille et avec deux curseurs.
- **Relief** : intensité, lissage, contraste des fibres.
- **Lumière rasante** animée, pilotée à la souris, ou fixe avec un curseur de direction.
- **Tirage** : carré ou rond ; 20, 30 ou 50 cm ; sans cadre, noir, bois ou alu ; papier mat, verre ou acrylique.
- **Clavier** : flèches pour tourner, `+` et `-` pour zoomer quand la vue 3D a le focus.

## Architecture

```
index.html               structure de la page
src/
  main.js                état de l'application, branchement de l'interface
  pipeline/
    detect.js            centre de la pupille, rayons pupille et iris   (pur)
    relief.js            carte de hauteur, normales                     (pur)
    image.js             décodage, recadrage, texture couleur           (navigateur)
  viewer.js              scène Three.js, lumière, caméra, limites du mode gratuit
  staging.js             support, cadres, verre, acrylique, mur
  catalog.js             options et prix fictifs                        (pur)
  export.js              PNG, vidéo, filigrane
public/demo/             trois iris de synthèse
scripts/make_demos.py    générateur de ces images (Python, optionnel)
test/                    tests des modules purs, avec `node --test`
```

De la photo au relief :

1. **Détection**, sur une vignette de 320 px. On cherche la tache sombre la plus ronde, la plus centrale et la plus contrastée, à plusieurs seuils. Les rayons viennent du profil de luminosité autour de ce centre, mesuré à gauche et à droite car les paupières masquent souvent le haut et le bas. Les médianes neutralisent le reflet du flash.
2. **Recadrage** carré centré sur la pupille, qui est noircie pour effacer le reflet.
3. **Détail local** : luminance moins son voisinage, ce qui ignore un éclairage inégal.
4. **Détail radial** : en vue polaire, les fibres deviennent des lignes droites. On lisse dans leur sens et on garde ce qui varie d'un angle à l'autre.
5. **Hauteur** : ces détails modulent une forme générale (creux de la pupille, bourrelet de la collerette, bord plat).
6. **Affichage** : une carte de déplacement de 256 px en demi-flottants déforme un disque en grille polaire ; une normal map de 1024 px porte le détail fin.

Changer l'intensité ne coûte rien (un uniforme). Lissage et contraste rejouent les étapes 5 et 6.

## Limites de la pseudo-3D

Une photo seule ne contient pas la profondeur. **Le relief est une interprétation esthétique, pas une mesure.**

- **Clair = haut, sombre = creux.** C'est souvent vrai pour les fibres et les cryptes. C'est faux pour une tache de pigment, qui sera creusée alors qu'elle est plate.
- **Les reflets dans l'iris** (fenêtre, anneau lumineux) deviennent des bosses. Seul le reflet situé dans la pupille est effacé.
- **Une photo floue, très compressée ou de moins de 800 px** donne un relief mou ou bruité. Augmenter le lissage aide.
- **La détection suppose une pupille sombre, à peu près ronde et entière.** Cils, paupière tombante ou pupille déformée demandent un centrage manuel. L'iris est supposé circulaire et centré sur la pupille.
- **Aucun usage médical ou d'identification.**
- Le tirage livré est plat : l'interface le précise à côté du prix.

## À savoir avant une mise en production

- **Le verrou Premium est une démonstration.** Il s'exécute dans le navigateur, donc un utilisateur averti le contourne. Pour vendre l'export HD, le fichier final doit être produit ou délivré par un serveur après paiement.
- **Prix et panier sont fictifs** et disparaissent au rechargement. Les prix se modifient dans `src/catalog.js`.
- La vidéo est enregistrée en temps réel : l'onglet doit rester visible pendant les 6 secondes.
- Les photos HEIC d'iPhone ne s'ouvrent que dans Safari. Ailleurs, un message demande un JPG, PNG ou WebP.
- WebGL 2 est requis.

## Feuille de route

1. Valider la détection sur un lot de vraies photos de la boutique, avec accord écrit des clients.
2. Paiement et livraison du fichier HD côté serveur.
3. Correction des reflets dans l'iris et séparation des taches de pigment.
4. Compositions à plusieurs iris (couple, famille).
5. Essai du cadre sur une photo du mur du client.
6. Export GLB pour la réalité augmentée ou l'impression 3D.
