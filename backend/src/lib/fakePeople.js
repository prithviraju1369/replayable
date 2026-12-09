// Made-up people for dynamic placeholders (lib/placeholderFormat.js): first and last names, a full
// name, a phone number, a street address, a city and a postcode, written the way the country writes
// them. Small lists of plain, common names of mixed origins; nothing here is a real person's record.
// A company is a last name, a line of work and the country's usual ending ("Patel Logistics Pvt Ltd"),
// and a website only ever an address under example.com or .example, which are kept for examples
// (RFC 2606) and are nobody's site.
// Phone numbers come from the ranges kept for films and examples where the country has one:
//   US, CA  555-0100 to 555-0199 (any area code)        GB  07700 900000 to 07700 900999
//   FR      06 39 98 00 00 to 06 39 98 99 99           AU  (0x) 5550 xxxx
//   DE      030 23125000 to 030 23125999
//   IN      no such range: a number in the usual mobile form (+91 9xxxx xxxxx)
import { randomInt } from 'node:crypto';

export const COUNTRIES = Object.freeze([
  { code: 'US', label: 'United States' },
  { code: 'GB', label: 'United Kingdom' },
  { code: 'IN', label: 'India' },
  { code: 'DE', label: 'Germany' },
  { code: 'FR', label: 'France' },
  { code: 'CA', label: 'Canada' },
  { code: 'AU', label: 'Australia' },
].map(Object.freeze));
export const COUNTRY_CODES = Object.freeze(COUNTRIES.map((c) => c.code));
export const PEOPLE_KINDS = Object.freeze(['first_name', 'last_name', 'full_name', 'username', 'phone', 'street_address', 'city', 'state', 'postcode', 'country_name', 'company', 'job_title', 'website']);

const words = (s) => s.trim().split(/\s*,\s*/);

const ENGLISH_FIRST = words(`James, Mary, John, Patricia, Robert, Jennifer, Michael, Linda, David, Elizabeth, William, Susan,
  Daniel, Sarah, Matthew, Emily, Anthony, Olivia, Mark, Sophia, Carlos, Maria, Jose, Ana, Wei, Mei, Ahmed, Fatima, Raj, Priya,
  Kenji, Yuki, Omar, Layla, Luca, Chloe, Noah, Grace, Ethan, Aisha`);
const ENGLISH_LAST = words(`Smith, Johnson, Williams, Brown, Jones, Garcia, Miller, Davis, Rodriguez, Martinez, Wilson,
  Anderson, Taylor, Thomas, Moore, Jackson, Martin, Lee, Thompson, White, Harris, Clark, Lewis, Walker, Hall, Young, Allen,
  King, Wright, Scott, Nguyen, Chen, Kim, Patel, Khan, Singh, Lopez, Hernandez, Murphy, Cohen`);

const NAMES = {
  US: { first: ENGLISH_FIRST, last: ENGLISH_LAST },
  CA: {
    first: words(`Liam, Emma, Noah, Olivia, William, Charlotte, Benjamin, Amelia, Lucas, Ava, Jacob, Chloe, Logan, Sophie,
      Nathan, Lea, Gabriel, Florence, Samuel, Alice, Thomas, Rosalie, Mohammed, Zara, Arjun, Simran, Jun, Mei, Ryan, Megan,
      Owen, Hannah, Ethan, Maya, Felix, Clara, Daniel, Nora, Marc, Julie`),
    last: words(`Smith, Brown, Tremblay, Martin, Roy, Wilson, MacDonald, Gagnon, Johnson, Taylor, Cote, Campbell, Anderson,
      Leblanc, Lee, Jones, White, Williams, Miller, Thompson, Gauthier, Young, Morin, Wong, Chen, Singh, Patel, Nguyen, Clark,
      Scott, Stewart, Bouchard, Pelletier, Fortin, Moore, Lavoie, King, Ross, Murray, Kelly`),
  },
  AU: {
    first: words(`Oliver, Charlotte, Jack, Amelia, William, Olivia, Noah, Isla, Thomas, Mia, James, Ava, Lucas, Grace,
      Henry, Chloe, Leo, Sophie, Ethan, Ruby, Harrison, Zoe, Lachlan, Matilda, Cooper, Evie, Mason, Harper, Ryan, Emily,
      Daniel, Hannah, Minh, Linh, Arjun, Priya, Hamish, Sienna, Angus, Layla`),
    last: words(`Smith, Jones, Williams, Brown, Wilson, Taylor, Johnson, White, Martin, Anderson, Thompson, Nguyen, Thomas,
      Walker, Harris, Lee, Ryan, Robinson, Kelly, King, Davis, Wright, Evans, Roberts, Green, Hall, Wood, Jackson, Clarke,
      Patel, Khan, Tran, Chen, Murphy, Campbell, Mitchell, Young, Hughes, Edwards, Turner`),
  },
  GB: {
    first: words(`Oliver, Olivia, George, Amelia, Harry, Isla, Jack, Ava, Charlie, Emily, Thomas, Sophie, Jacob, Grace,
      Alfie, Mia, Oscar, Poppy, James, Ella, William, Lily, Leo, Evie, Mohammed, Aisha, Arjun, Priya, Daniel, Hannah, Samuel,
      Freya, Joshua, Chloe, Ethan, Ruby, Kwame, Zara, Rhys, Niamh`),
    last: words(`Smith, Jones, Williams, Taylor, Brown, Davies, Evans, Wilson, Thomas, Johnson, Roberts, Robinson,
      Thompson, Wright, Walker, White, Edwards, Hughes, Green, Hall, Lewis, Harris, Clarke, Patel, Jackson, Wood, Turner,
      Martin, Cooper, Hill, Ward, Morris, Khan, Ali, Begum, Campbell, Murphy, Kelly, Okafor, Chen`),
  },
  IN: {
    first: words(`Aarav, Ananya, Vivaan, Diya, Aditya, Saanvi, Arjun, Aadhya, Rohan, Isha, Vihaan, Kavya, Rahul, Priya,
      Sai, Meera, Karan, Neha, Amit, Pooja, Vikram, Sneha, Ravi, Anjali, Suresh, Lakshmi, Arun, Divya, Imran, Ayesha, Farhan,
      Zoya, Harpreet, Simran, Joseph, Mary, Thomas, Rekha, Nikhil, Tanvi`),
    last: words(`Sharma, Verma, Gupta, Singh, Kumar, Patel, Shah, Mehta, Reddy, Rao, Nair, Menon, Iyer, Pillai, Das,
      Bose, Chatterjee, Banerjee, Mukherjee, Joshi, Kulkarni, Deshpande, Jain, Agarwal, Malhotra, Kapoor, Chopra, Khan,
      Ahmed, Sheikh, Fernandes, D'Souza, Thomas, Gill, Sandhu, Bhat, Naidu, Mishra, Pandey, Yadav`),
  },
  DE: {
    first: words(`Lukas, Anna, Leon, Mia, Finn, Emma, Paul, Hannah, Jonas, Lea, Felix, Lena, Elias, Sophie, Noah, Marie,
      Ben, Laura, Luis, Lina, Maximilian, Clara, Tim, Julia, Jan, Sarah, David, Katharina, Mehmet, Ayse, Emre, Elif, Ali,
      Fatma, Piotr, Agnieszka, Ivan, Natalia, Matteo, Sofia`),
    last: words(`Müller, Schmidt, Schneider, Fischer, Weber, Meyer, Wagner, Becker, Schulz, Hoffmann, Schäfer, Koch,
      Bauer, Richter, Klein, Wolf, Schröder, Neumann, Schwarz, Zimmermann, Braun, Krüger, Hofmann, Hartmann, Lange, Schmitt,
      Werner, Krause, Meier, Lehmann, Yilmaz, Kaya, Demir, Nowak, Kowalski, Popescu, Rossi, Ivanov, Nguyen, Hansen`),
  },
  FR: {
    first: words(`Gabriel, Louise, Léo, Emma, Raphaël, Jade, Louis, Alice, Arthur, Chloé, Jules, Lina, Hugo, Léa, Lucas,
      Manon, Adam, Camille, Nathan, Inès, Thomas, Sarah, Paul, Juliette, Antoine, Claire, Mohamed, Yasmine, Karim, Amira,
      Mamadou, Aminata, Julien, Marie, Nicolas, Sophie, Pierre, Anne, Théo, Zoé`),
    last: words(`Martin, Bernard, Thomas, Petit, Robert, Richard, Durand, Dubois, Moreau, Laurent, Simon, Michel,
      Lefebvre, Leroy, Roux, David, Bertrand, Morel, Fournier, Girard, Bonnet, Dupont, Lambert, Fontaine, Rousseau, Vincent,
      Muller, Faure, Andre, Mercier, Garcia, Martinez, Lopez, Benali, Haddad, Diallo, Traore, Nguyen, Rossi, Da Silva`),
  },
};

const STREETS = {
  US: words(`Main Street, Oak Avenue, Maple Street, Park Avenue, Pine Street, Cedar Lane, Elm Street, Washington Avenue,
    Lake Drive, Hill Road, Sunset Boulevard, River Road, Church Street, Highland Avenue, Spring Street, Walnut Street,
    Center Street, Jefferson Avenue, Lincoln Way, Market Street`),
  CA: words(`King Street, Queen Street, Main Street, Yonge Street, Maple Avenue, Wellington Street, Church Street,
    Victoria Avenue, Elm Street, Dundas Street, Lakeshore Road, Pine Crescent, Rue Saint-Denis, Rue Sherbrooke, Bay Street,
    Oak Street, Park Avenue, Birch Drive, College Street, Water Street`),
  AU: words(`George Street, Elizabeth Street, King Street, Queen Street, Victoria Road, Church Street, High Street,
    Station Street, Park Road, Albert Street, William Street, Smith Street, Beach Road, Main Road, Wattle Avenue,
    Bridge Road, Hill Street, Railway Parade, Collins Street, Ocean Street`),
  GB: words(`High Street, Station Road, Church Street, Park Road, Victoria Road, Green Lane, Manor Road, Church Lane,
    Park Avenue, The Avenue, Queens Road, London Road, Kings Road, Mill Lane, School Lane, New Road, North Street,
    Grange Road, York Road, Albert Road`),
  IN: words(`MG Road, Station Road, Gandhi Road, Nehru Street, Park Street, Main Road, Temple Street, Church Road,
    Market Road, Lake View Road, Hill Road, Brigade Road, Ring Road, College Road, Linking Road, Anna Salai,
    Residency Road, Mall Road, Netaji Subhash Marg, Rajaji Street`),
  DE: words(`Hauptstraße, Schulstraße, Gartenstraße, Bahnhofstraße, Dorfstraße, Bergstraße, Birkenweg, Lindenstraße,
    Kirchstraße, Waldstraße, Ringstraße, Schillerstraße, Goethestraße, Am Markt, Wiesenweg, Rosenweg, Feldstraße,
    Mühlenweg, Parkstraße, Friedrichstraße`),
  FR: words(`rue de la République, rue Victor Hugo, rue de la Paix, avenue Jean Jaurès, rue Pasteur, rue de l'Église,
    boulevard Gambetta, place de la Mairie, rue du Moulin, rue des Écoles, avenue de la Gare, rue Nationale,
    rue du Château, allée des Tilleuls, rue Jules Ferry, chemin des Vignes, rue de Paris, avenue Foch, rue Voltaire,
    rue des Lilas`),
};

const CITIES = {
  US: words(`New York, Los Angeles, Chicago, Houston, Phoenix, Philadelphia, San Antonio, San Diego, Dallas, Austin,
    Seattle, Denver, Boston, Atlanta, Portland`),
  CA: words(`Toronto, Montreal, Vancouver, Calgary, Edmonton, Ottawa, Winnipeg, Quebec City, Hamilton, Halifax, Victoria,
    Saskatoon, Regina, London, Kitchener`),
  AU: words(`Sydney, Melbourne, Brisbane, Perth, Adelaide, Gold Coast, Canberra, Newcastle, Wollongong, Hobart, Geelong,
    Townsville, Cairns, Darwin, Toowoomba`),
  GB: words(`London, Birmingham, Manchester, Leeds, Glasgow, Liverpool, Bristol, Sheffield, Edinburgh, Cardiff, Leicester,
    Nottingham, Newcastle, Belfast, Brighton`),
  IN: words(`Mumbai, Delhi, Bengaluru, Hyderabad, Chennai, Kolkata, Pune, Ahmedabad, Jaipur, Lucknow, Kochi, Chandigarh,
    Indore, Bhopal, Coimbatore`),
  DE: words(`Berlin, Hamburg, München, Köln, Frankfurt am Main, Stuttgart, Düsseldorf, Leipzig, Dortmund, Essen, Bremen,
    Dresden, Hannover, Nürnberg, Freiburg`),
  FR: words(`Paris, Marseille, Lyon, Toulouse, Nice, Nantes, Strasbourg, Montpellier, Bordeaux, Lille, Rennes, Reims,
    Toulon, Grenoble, Dijon`),
};

const STATES = {
  US: words(`California, Texas, New York, Florida, Illinois, Pennsylvania, Ohio, Georgia, Washington, Massachusetts,
    Colorado, Arizona, Oregon, Michigan, Virginia`),
  CA: words(`Ontario, Quebec, British Columbia, Alberta, Manitoba, Saskatchewan, Nova Scotia, New Brunswick,
    Newfoundland and Labrador, Prince Edward Island`),
  AU: words(`New South Wales, Victoria, Queensland, Western Australia, South Australia, Tasmania,
    Australian Capital Territory, Northern Territory`),
  GB: words(`Greater London, Kent, Essex, Surrey, Hampshire, Devon, Cornwall, Lancashire, West Yorkshire,
    Greater Manchester, West Midlands, Norfolk, Oxfordshire, Merseyside, Cheshire`),
  IN: words(`Maharashtra, Karnataka, Tamil Nadu, Kerala, Delhi, Gujarat, Rajasthan, Uttar Pradesh, West Bengal,
    Telangana, Punjab, Madhya Pradesh, Haryana, Andhra Pradesh, Goa`),
  DE: words(`Baden-Württemberg, Bayern, Berlin, Brandenburg, Bremen, Hamburg, Hessen, Mecklenburg-Vorpommern,
    Niedersachsen, Nordrhein-Westfalen, Rheinland-Pfalz, Saarland, Sachsen, Sachsen-Anhalt, Schleswig-Holstein, Thüringen`),
  FR: words(`Île-de-France, Auvergne-Rhône-Alpes, Bourgogne-Franche-Comté, Bretagne, Centre-Val de Loire, Corse, Grand Est,
    Hauts-de-France, Normandie, Nouvelle-Aquitaine, Occitanie, Pays de la Loire, Provence-Alpes-Côte d'Azur`),
};
const COMPANY_ENDINGS = { US: ['Inc.', 'LLC', 'Co.'], CA: ['Inc.', 'Ltd.'], AU: ['Pty Ltd'], GB: ['Ltd'], IN: ['Pvt Ltd'], DE: ['GmbH', 'AG'], FR: ['SARL', 'SAS'] };
const LINES_OF_WORK = words(`Logistics, Consulting, Foods, Systems, Studio, Labs, Trading, Partners, Builders, Health, Media,
  Software, Engineering, Supplies, Analytics, Design, Travel, Energy`);
const JOB_TITLES = words(`Software Engineer, Product Manager, QA Engineer, Test Lead, Data Analyst, Project Manager,
  Sales Manager, Account Executive, Marketing Specialist, Customer Support Agent, Operations Manager, HR Coordinator,
  Financial Analyst, Accountant, UX Designer, Graphic Designer, Office Manager, Business Analyst, DevOps Engineer,
  Nurse, Teacher, Store Manager, Warehouse Supervisor, Chef, Consultant`);

const pick = (list, random) => list[random(0, list.length)];
const digits = (n, random) => Array.from({ length: n }, () => String(random(0, 10))).join('');
const letter = (set, random) => set[random(0, set.length)];

const NANP_AREAS = { US: ['212', '312', '415', '617', '206', '512', '303', '404', '305', '702'], CA: ['416', '604', '514', '613', '403', '780', '902', '204'] };
function phone(country, random) {
  switch (country) {
    case 'GB': return `07700 900${digits(3, random)}`;
    case 'IN': return `+91 9${digits(4, random)} ${digits(5, random)}`;
    case 'DE': return `030 23125${digits(3, random)}`;
    case 'FR': return `06 39 98 ${digits(2, random)} ${digits(2, random)}`;
    case 'AU': return `(0${pick(['2', '3', '7', '8'], random)}) 5550 ${digits(4, random)}`;
    default: return `(${pick(NANP_AREAS[country] || NANP_AREAS.US, random)}) 555-01${digits(2, random)}`;
  }
}

const GB_AREAS = ['SW', 'SE', 'NW', 'N', 'E', 'W', 'EC', 'M', 'B', 'LS', 'G', 'BS', 'L', 'NE', 'S', 'CF', 'EH', 'NG', 'LE', 'BN'];
const GB_INWARD = 'ABDEFGHJLNPQRSTUWXYZ';
const CA_FIRST = 'ABCEGHJKLMNPRSTVXY';
const CA_OTHER = 'ABCEGHJKLMNPRSTVWXYZ';
function postcode(country, random) {
  switch (country) {
    case 'GB': return `${pick(GB_AREAS, random)}${random(1, 21)} ${random(0, 10)}${letter(GB_INWARD, random)}${letter(GB_INWARD, random)}`;
    case 'IN': return `${random(1, 9)}${digits(5, random)}`;
    case 'DE': return String(random(1067, 99999)).padStart(5, '0');
    case 'FR': return `${String(random(1, 96)).padStart(2, '0')}${digits(3, random)}`;
    case 'CA': return `${letter(CA_FIRST, random)}${random(0, 10)}${letter(CA_OTHER, random)} ${random(0, 10)}${letter(CA_OTHER, random)}${random(0, 10)}`;
    case 'AU': return String(random(2000, 8000));
    default: return String(random(10000, 100000));
  }
}

function streetAddress(country, random) {
  const street = pick(STREETS[country], random);
  switch (country) {
    case 'DE': return `${street} ${random(1, 151)}`;
    case 'IN': return `${random(1, 301)}, ${street}`;
    case 'FR': return `${random(1, 151)} ${street}`;
    case 'GB': return `${random(1, 201)} ${street}`;
    default: return `${random(1, 10000)} ${street}`;
  }
}

// Plain a–z for a username or an address: Müller → muller, D'Souza → dsouza, Straße → strasse.
export function plainLetters(text) {
  return String(text).replace(/ß/g, 'ss').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]/g, '');
}
function username(c, random) {
  const first = plainLetters(pick(NAMES[c].first, random)), last = plainLetters(pick(NAMES[c].last, random));
  return `${first}${pick(['.', '_'], random)}${last}${random(10, 10000)}`;
}
function company(c, random) {
  return `${pick(NAMES[c].last, random)} ${pick(LINES_OF_WORK, random)} ${pick(COMPANY_ENDINGS[c], random)}`;
}
function website(c, random) {
  const name = `${plainLetters(pick(NAMES[c].last, random))}-${plainLetters(pick(LINES_OF_WORK, random))}`;
  return random(0, 2) === 0 ? `https://www.${name}.example` : `https://${name}.example.com`;
}

/**
 * One made-up value of `kind` (PEOPLE_KINDS) for `country` (COUNTRY_CODES; the US otherwise).
 * `random(min, max)` gives a whole number from min to max - 1 (crypto's randomInt; fixed in tests).
 */
export function makePersonValue(kind, country = 'US', random = randomInt) {
  const c = COUNTRY_CODES.includes(country) ? country : 'US';
  const names = NAMES[c];
  switch (kind) {
    case 'first_name': return pick(names.first, random);
    case 'last_name': return pick(names.last, random);
    case 'full_name': return `${pick(names.first, random)} ${pick(names.last, random)}`;
    case 'phone': return phone(c, random);
    case 'street_address': return streetAddress(c, random);
    case 'city': return pick(CITIES[c], random);
    case 'postcode': return postcode(c, random);
    case 'username': return username(c, random);
    case 'state': return pick(STATES[c], random);
    case 'country_name': return COUNTRIES.find((x) => x.code === c).label;
    case 'company': return company(c, random);
    case 'job_title': return pick(JOB_TITLES, random);
    case 'website': return website(c, random);
    default: return '';
  }
}

// For tests: the lists themselves.
export const LISTS = Object.freeze({ NAMES, STREETS, CITIES, STATES });
