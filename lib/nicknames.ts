/**
 * Given names and the nicknames people go by instead, for suggesting that two cast members may be
 * one person: "Bob Smith" and "Robert Smith". Two names match when they're in the same entry, so
 * "Ted" matches both Edward and Theodore, but Edward never matches Theodore.
 *
 * Only lists nicknames that aren't the start of the name, since `matchNames` already matches those:
 * i.e. Chris for Christopher, or Jen for Jennifer, don't need to be here.
 * Each spelling of a name needs its own entry, since i.e. Nick isn't the start of Nicolas any more than Nicholas.
 * Lowercase, without accents.
 */
const NICKNAMES: string[][] = [
  // Men's names
  ['albert', 'al', 'bert'],
  ['alejandro', 'alex'],
  ['alexander', 'xander', 'sasha'],
  ['alfred', 'al', 'alfie'],
  ['alan', 'al'],
  ['allan', 'al'],
  ['allen', 'al'],
  ['alberto', 'beto'],
  ['andrew', 'andy', 'drew'],
  ['anthony', 'tony'],
  ['antonio', 'tony'],
  ['augustus', 'gus'],
  ['august', 'gus'],
  ['benjamin', 'benji', 'benny'],
  ['charles', 'charlie', 'chuck', 'chaz'],
  ['christopher', 'kit', 'topher'],
  ['daniel', 'danny'],
  ['david', 'dave', 'davey', 'davy'],
  ['donald', 'donnie'],
  ['eduardo', 'lalo'],
  ['edward', 'ed', 'eddie', 'eddy', 'ted', 'teddy', 'ned'],
  ['ezekiel', 'zeke'],
  ['francis', 'frank', 'frankie'],
  ['francisco', 'paco', 'pancho', 'frank'],
  ['frederick', 'freddie', 'freddy'],
  ['gabriel', 'gabe', 'gabby'],
  ['gerald', 'jerry', 'gerry'],
  ['harold', 'harry', 'hal'],
  ['henry', 'hank', 'harry'],
  ['ignacio', 'nacho'],
  ['jacob', 'jake'],
  ['james', 'jim', 'jimmy', 'jamie'],
  ['jesus', 'chuy'],
  ['john', 'jack'],
  ['jonathan', 'jonny', 'johnny'],
  ['johnathan', 'jonny', 'johnny'],
  ['jose', 'pepe'],
  ['joseph', 'joe', 'joey'],
  ['kenneth', 'kenny'],
  ['lawrence', 'larry'],
  ['laurence', 'larry'],
  ['leonard', 'lenny'],
  ['martin', 'marty'],
  ['michael', 'mike', 'mikey', 'mick', 'mickey'],
  ['montgomery', 'monty'],
  ['nathan', 'nate'],
  ['nathaniel', 'nate'],
  ['nicholas', 'nick', 'nicky'],
  ['nicolas', 'nick', 'nicky'],
  ['nickolas', 'nicky'],
  ['nikolas', 'nick', 'nicky'],
  ['patrick', 'paddy', 'patty'],
  ['richard', 'rick', 'ricky', 'richie', 'dick'],
  ['robert', 'bob', 'bobby', 'robbie', 'bert'],
  ['roberto', 'beto'],
  ['ronald', 'ronnie'],
  ['samuel', 'sammy'],
  ['stephen', 'steve', 'stevie'],
  ['steven', 'stevie'],
  ['terrence', 'terry'],
  ['terence', 'terry'],
  ['theodore', 'ted', 'teddy'],
  ['thomas', 'tom', 'tommy'],
  ['timothy', 'timmy'],
  ['vincent', 'vinny', 'vinnie'],
  ['walter', 'wally'],
  ['william', 'bill', 'billy', 'willie', 'liam'],
  ['zachary', 'zack'],

  // Women's names
  ['abigail', 'abby', 'gail'],
  ['alejandra', 'alex'],
  ['alexandra', 'sasha', 'sandy', 'lexi', 'lexie'],
  ['alison', 'allie', 'ally'],
  ['allison', 'allie', 'ally'],
  ['amanda', 'mandy'],
  ['angela', 'angie'],
  ['anne', 'annie'],
  ['barbara', 'barbie'],
  ['beatrice', 'trixie'],
  ['cassandra', 'cassie', 'sandy'],
  ['catherine', 'cathy', 'cate', 'kate', 'katie'],
  ['christina', 'tina', 'chrissy'],
  ['christine', 'chrissy'],
  ['constance', 'connie'],
  ['cynthia', 'cindy'],
  ['deborah', 'debbie'],
  ['dolores', 'lola'],
  ['dorothy', 'dot', 'dottie', 'dolly'],
  ['eleanor', 'ellie', 'nell'],
  ['elizabeth', 'liz', 'lizzie', 'beth', 'betsy', 'betty', 'libby'],
  ['elisabeth', 'liz', 'lizzie', 'beth', 'betsy', 'betty', 'libby'],
  ['emily', 'em'],
  ['emma', 'em'],
  ['frances', 'frankie', 'franny'],
  ['gabriella', 'gabby'],
  ['gabrielle', 'gabby'],
  ['guadalupe', 'lupe'],
  ['harriet', 'hattie'],
  ['isabel', 'izzy', 'bella'],
  ['isabella', 'izzy', 'bella'],
  ['isabelle', 'izzy', 'bella'],
  ['jacqueline', 'jackie'],
  ['jennifer', 'jenny'],
  ['jessica', 'jessie'],
  ['joanna', 'jo'],
  ['joanne', 'jo'],
  ['josephine', 'jo', 'josie'],
  ['judith', 'judy'],
  ['katherine', 'kate', 'katie', 'kathy'],
  ['katharine', 'kate', 'katie', 'kathy'],
  ['kathryn', 'kate', 'katie', 'kathy'],
  ['lucinda', 'cindy', 'lucy'],
  ['madeline', 'maddie', 'maddy'],
  ['madeleine', 'maddie', 'maddy'],
  ['madison', 'maddie', 'maddy'],
  ['margaret', 'maggie', 'meg', 'peggy', 'marge'],
  ['mary', 'molly'],
  ['melissa', 'missy'],
  ['michelle', 'shelly'],
  ['natasha', 'tasha', 'sasha'],
  ['nicole', 'nikki', 'nicki'],
  ['olivia', 'liv', 'livvy', 'ollie'],
  ['patricia', 'patty', 'trish', 'tricia'],
  ['penelope', 'penny'],
  ['rebecca', 'becca', 'becky'],
  ['samantha', 'sammy'],
  ['sarah', 'sally', 'sadie'],
  ['sara', 'sally', 'sadie'],
  ['susan', 'sue', 'susie', 'suzy'],
  ['teresa', 'terry', 'tess', 'tessa'],
  ['theresa', 'terry', 'tess', 'tessa'],
  ['victoria', 'vicky', 'tori'],
  ['virginia', 'ginny', 'ginger'],
];

/** The entries each name is in, by position in `NICKNAMES` */
const entriesByName = new Map<string, number[]>();
NICKNAMES.forEach((names, entry) => {
  for (const name of names) {
    entriesByName.set(name, [...(entriesByName.get(name) ?? []), entry]);
  }
});

/** Whether two different names are listed together, as a name and its nickname or two nicknames */
export function areNicknames(a: string, b: string): boolean {
  if (a === b) return false;
  const entries = entriesByName.get(a) ?? [];
  return entries.some((entry) => NICKNAMES[entry].includes(b));
}

/** Every other name listed with this one, for searching by each of them */
export function getNicknames(name: string): string[] {
  const names = (entriesByName.get(name) ?? []).flatMap(
    (entry) => NICKNAMES[entry],
  );
  return [...new Set(names)].filter((other) => other !== name);
}
