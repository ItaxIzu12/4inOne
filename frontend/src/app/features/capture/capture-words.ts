/** Wortlisten der Schnellerfassung (D42, V3 Stufe 4). Feste Regeln, kein Modell (D20). Alles kleingeschrieben. */
const list = (text: string) => text.trim().split(/\s+/);

/** Auch als Ende eines zusammengesetzten Wortes: „Hafermilch“, „Vollkornbrot“, „Katzenfutter“. */
export const PRODUCT_ENDINGS = list(`
  milch joghurt käse butter quark sahne margarine brot brötchen toastbrot croissant brezel kuchen kekse
  apfel äpfel birnen banane bananen tomate tomaten gurke gurken salat kartoffel kartoffeln zwiebel zwiebeln karotten möhren
  paprika brokkoli spinat zucchini avocado avocados zitrone zitronen beeren trauben pilze champignons knoblauch ingwer gemüse obst
  fleisch hähnchen wurst würstchen schinken salami lachs thunfisch tofu pizza pommes
  nudeln spaghetti mehl zucker honig marmelade müsli haferflocken linsen bohnen ketchup senf essig olivenöl gewürze schokolade chips
  kaffee wasser limonade cola
  shampoo duschgel zahnpasta zahnbürste zahnbürsten deo taschentücher windeln sonnencreme pflaster
  klopapier toilettenpapier küchenrolle spülmittel waschmittel weichspüler müllbeutel alufolie backpapier schwämme batterien katzenstreu futter
`);
/** Nur als ganzes Wort: als Ende träfen sie „Feier“, „Preis“, „Schwein“ oder „Wirtschaft“. */
export const PRODUCT_WORDS = new Set(list(`
  ei eier reis eis öl tee salz pfeffer saft bier wein sekt hack hackfleisch fisch nüsse toast seife hefe mais lauch kohl apfelsaft orangensaft
`));

/** Ein Tag dazu macht daraus einen Termin; auch als Wortende („Zahnarzt“, „Elternabend“). */
export const EVENT_ENDINGS = list(`
  arzt ärztin termin geburtstag treffen meeting konzert hochzeit party friseur kino theater elternabend besuch training besprechung
  prüfung feier vorstellung abendessen mittagessen frühstück
`);

/** Tätigkeit am Ende macht daraus eine Aufgabe: „Zahnarzt anrufen“. Weitere klein geschriebene Wörter auf -en siehe Regeln. */
export const TASK_VERBS = new Set(list(`
  anrufen abholen aufräumen ausfüllen beantragen bestellen bezahlen buchen bringen einkaufen erledigen erneuern holen kaufen kündigen
  mitbringen besorgen packen planen prüfen putzen reparieren schreiben senden sortieren überweisen umtauschen verlängern vorbereiten
  waschen wechseln zahlen zurückgeben
`));
/** Sehen aus wie Tätigkeiten, sind im Alltag aber Termine oder Dinge. */
export const NOT_VERBS = new Set(list('essen treffen gehen laufen schwimmen turnen reiten morgen garten kindergarten'));
export const BUY_VERBS = new Set(['kaufen', 'einkaufen', 'besorgen', 'holen', 'mitbringen']);
export const PAY_VERBS = new Set(['bezahlen', 'zahlen', 'überweisen']);
export const INCOME_WORDS = new Set(list('gehalt lohn einnahme honorar kindergeld trinkgeld rente bafög steuererstattung taschengeld'));
/** Deuten auf einen Satz statt auf einen Artikel. */
export const LINK_WORDS = new Set(list('für mit von bei nach zu zum zur in im an am auf über wegen ohne'));
