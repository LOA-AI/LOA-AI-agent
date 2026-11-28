// Contrôles d'authenticité, par jeu. Aucun contrôle seul ne prouve qu'une carte est authentique :
// ce sont des indices à croiser, et à comparer avec une carte dont on est sûr.

const AUTH_COMMON = [
  ["Toucher et rigidité", "Une carte officielle est rigide, avec un léger ressort. Papier trop souple, trop épais ou cartonné : méfiance. Comparez avec une carte courante du même jeu dont vous êtes sûr."],
  ["Test de la lumière", "Éclairez la carte par l'arrière avec la lampe d'un téléphone. Les cartes officielles laissent passer peu de lumière, de façon régulière. Un halo vif ou irrégulier est suspect. C'est un indice, pas une preuve : comparez toujours à une carte sûre."],
  ["Impression à la loupe (×10 à ×30)", "L'impression officielle forme de petits points réguliers en rosette. Des points flous, des lignes ou des aplats pixelisés indiquent une copie."],
  ["Texte et polices", "Police, accents, espacements et symboles identiques à une carte sûre de la même extension. Texte trop gras, flou ou fautes : suspect."],
  ["Dos de la carte", "Couleur, dégradé et logo nets et bien centrés, comme sur une carte sûre. Teinte trop claire ou trop foncée, logo décalé : suspect."],
  ["Tranche", "La tranche d'une carte officielle est régulière et laisse souvent voir une fine couche interne sombre. Une tranche lisse, trop blanche ou colorée est suspecte."],
  ["Numéro, extension et mentions légales", "Numéro de collection, symbole d'extension, année et ligne de copyright doivent correspondre à l'image officielle de cette carte."],
  ["Prix et vendeur", "Un prix très inférieur au marché, un vendeur sans historique ou des photos copiées sur internet sont des signaux d'alerte."],
];
const AUTH_GENERIC = [["Code et extension", "Le code de la carte, l'extension et la rareté doivent correspondre à l'image officielle de la même impression."]];
const AUTH_BY_GAME = {
  pokemon: [
    ["Relief et motif du holo", "Les cartes ultra rares récentes ont une texture en relief que l'on sent au doigt, et un motif holo propre à l'extension. Un holo plat et uniforme, comme du papier aluminium, est suspect."],
    ["PV, types et symboles", "Les symboles d'énergie, les PV et la police du nom sont nets et alignés comme sur une carte sûre. Décalages ou symboles déformés : suspect."],
    ["Numéro supérieur au total", "Un numéro qui dépasse le total de l'extension (par exemple 223/197) est normal pour les raretés secrètes. Vérifiez qu'il existe dans l'extension."],
    ["Cartes dorées ou métalliques", "Les cartes entièrement dorées ou en métal, sans extension répertoriée, sont presque toujours des objets de fantaisie."],
  ],
  magic: [
    ["Dos officiel", "Le dos standard est brun avec le logo ovale Magic: The Gathering, net et centré. Un autre dos n'est pas légal, sauf pour les cartes recto verso."],
    ["Couche interne noire", "Les cartes Magic ont une couche interne sombre : à la lumière, elles ne laissent presque rien passer. Une carte qui s'éclaire facilement est suspecte."],
    ["Bas de carte", "Nom de l'artiste, numéro de collection, code de l'extension et mention © Wizards of the Coast : polices nettes et cohérentes avec l'image officielle."],
    ["Foil", "Le foil officiel a un aspect nacré et courbe légèrement la carte. Un effet miroir uniforme est suspect."],
    ["Cartes anciennes de grande valeur", "Pour Alpha, Beta, Unlimited ou la Reserved List, faites authentifier la carte (PSA, BGS, CGC) avant l'achat : des contrefaçons de haut niveau existent."],
  ],
  yugioh: [
    ["Hologramme", "Selon l'époque, la carte porte un petit hologramme en bas à droite. Absent ou imprimé à plat sur une carte qui devrait en avoir un : suspect."],
    ["Code, langue et édition", "Le code (par exemple LOB-FR001), la langue et la mention d'édition (1st Edition, Unlimited) doivent exister dans l'extension. Une 1ère édition vaut beaucoup plus : vérifiez le tampon."],
    ["Finition de la rareté", "Comparez le foil du nom et de l'illustration avec l'image officielle de la même rareté (Ultra, Secret, Ghost Rare)."],
  ],
  onepiece: [["Code de la carte", "Le code (par exemple OP01-003), la rareté et l'illustration doivent correspondre à l'image officielle. Les versions alternatives (Parallel, Manga) ont une finition particulière à comparer."]],
  lorcana: [["Numéro et finition", "Le numéro, l'extension et la rareté doivent correspondre à l'image officielle. Comparez la finition foil avec la même carte."]],
  sport: [
    ["Cartes anciennes et très chères", "Les cartes recherchées (Jordan Fleer 1986, Mantle, Brady...) sont très contrefaites : n'achetez que gradées, avec un certificat vérifié."],
    ["Autographes", "Exigez un certificat d'un authentificateur reconnu (PSA/DNA, JSA, Beckett) et vérifiez son numéro en ligne."],
    ["Cartes numérotées", "Le numéro de série (par exemple 12/99) doit être imprimé ou en relief, et cohérent avec le produit."],
  ],
};
export const AUTH_GRADED = [
  ["Numéro de certificat", "Saisissez-le sur le site de l'organisme : la carte, l'année et la note affichées doivent correspondre à votre boîtier."],
  ["Boîtier", "Pas de fissure, de colle ni de trace de réouverture. Étiquette nette, polices régulières, code QR ou code-barres lisible."],
  ["Carte dans le boîtier", "Comparez-la avec la photo du certificat quand l'organisme la publie. Une carte plus abîmée que la note annoncée est suspecte."],
];
export const CERT_LINKS = [["PSA", "https://www.psacard.com/cert"], ["Beckett (BGS)", "https://www.beckett.com/grading/card-lookup"], ["CGC", "https://www.cgccards.com/certlookup/"]];

const GAME_KEY = { mtg: "magic", sports: "sport" };

export function authChecks(gameId) {
  const key = GAME_KEY[gameId] || gameId;
  return [...(AUTH_BY_GAME[key] || AUTH_GENERIC), ...AUTH_COMMON];
}
