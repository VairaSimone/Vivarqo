export type GeneticInheritanceMode = "autosomal_recessive" | "dominant" | "incomplete_dominant" | "codominant";

export interface GeneticStarterAllele {
  symbol: string;
  name: string;
  description: string;
  isReference: boolean;
}

export interface GeneticStarterLocus {
  symbol: string;
  name: string;
  inheritanceMode: GeneticInheritanceMode;
  description: string;
  phenotypeRules: Record<string, string>;
  alleles: GeneticStarterAllele[];
}

export interface GeneticStarterGene {
  symbol: string;
  name: string;
  description: string;
  locus: GeneticStarterLocus;
}

export interface GeneticStarterPack {
  id: string;
  name: string;
  scientificName: string;
  aliases: string[];
  description: { it: string; en: string };
  evidence: { it: string; en: string };
  caveats: { it: string; en: string };
  sources: Array<{ title: string; url: string }>;
  genes: GeneticStarterGene[];
}

const referenceAllele = (): GeneticStarterAllele => ({
  symbol: "WT",
  name: "Wild type",
  description: "Allele di riferimento non associato al morph modellato.",
  isReference: true,
});

function recessiveAlleles(symbol: string, morph: string): GeneticStarterAllele[] {
  return [
    referenceAllele(),
    {
      symbol,
      name: morph,
      description: "Variante associata al morph. La presenza di una sola copia viene registrata come portatore.",
      isReference: false,
    },
  ];
}

function recessiveRules(symbol: string, morph: string): Record<string, string> {
  const carrier = "WT|" + symbol;
  const visual = symbol + "|" + symbol;
  return {
    "WT|WT": "Non visuale",
    [carrier]: "Portatore (het) " + morph,
    [visual]: morph + " visuale",
  };
}

function recessiveGene(input: {
  symbol: string;
  name: string;
  locusSymbol: string;
  morph: string;
  alleleSymbol: string;
  description: string;
}): GeneticStarterGene {
  return {
    symbol: input.symbol,
    name: input.name,
    description: input.description,
    locus: {
      symbol: input.locusSymbol,
      name: input.morph,
      inheritanceMode: "autosomal_recessive",
      description: "Modello monolocus recessivo per " + input.morph + ". Il genotipo WT|" + input.alleleSymbol +
        " è un portatore; " + input.alleleSymbol + "|" + input.alleleSymbol + " è il genotipo visuale nel modello.",
      phenotypeRules: recessiveRules(input.alleleSymbol, input.morph),
      alleles: recessiveAlleles(input.alleleSymbol, input.morph),
    },
  };
}

export const GENETIC_STARTER_PACKS: GeneticStarterPack[] = [
  {
    id: "ball-python",
    name: "Pitone reale · Ball Python",
    scientificName: "Python regius",
    aliases: ["ball python", "royal python", "pitone reale", "pitone reale africano"],
    description: {
      it: "Quattro morph mendeliani recessivi documentati per il pitone reale: Albino, Lavender Albino, Ultramel e Piebald.",
      en: "Four documented recessive Mendelian morphs for ball pythons: Albino, Lavender Albino, Ultramel and Piebald.",
    },
    evidence: {
      it: "Le varianti associate ad Albino, Lavender Albino e Ultramel sono state studiate a livello molecolare; per Piebald è stata identificata una variante candidata in TFEC.",
      en: "Variants associated with Albino, Lavender Albino and Ultramel have been studied at the molecular level; a candidate TFEC variant has been reported for Piebald.",
    },
    caveats: {
      it: "È un catalogo iniziale, non un test genetico. Le linee e le varianti non sono intercambiabili: registra la linea effettiva. I simboli alb e ulm sono etichette aggregate per i rispettivi morph: gli studi riportano più varianti/haplotipi associati a TYR e TYRP1, ma questo pacchetto non distingue le singole varianti né le combinazioni composte. Non sono inclusi morph poligenici, linkage o combinazioni complesse.",
      en: "This is a starter catalogue, not a genetic test. Lines and variants are not interchangeable: record the actual line. The alb and ulm symbols are aggregate labels for their respective morphs: studies report multiple variants/haplotypes associated with TYR and TYRP1, but this pack does not distinguish individual variants or compound combinations. Polygenic morphs, linkage and complex combinations are not included.",
    },
    sources: [
      { title: "Brown et al. (2022), PLOS ONE — Albino, Lavender Albino and Ultramel", url: "https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0276376" },
      { title: "Piebaldism and chromatophore development in reptiles (2023)", url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC10712277/" },
    ],
    genes: [
      recessiveGene({
        symbol: "TYR", name: "Tyrosinase · Albino", locusSymbol: "ALB", morph: "Albino", alleleSymbol: "alb",
        description: "Il morph Albino di Python regius è stato associato a varianti in TYR. La voce rappresenta il modello della linea Albino, non tutte le forme di ipomelanismo.",
      }),
      recessiveGene({
        symbol: "OCA2", name: "OCA2 · Lavender Albino", locusSymbol: "LAV", morph: "Lavender Albino", alleleSymbol: "lav",
        description: "Brown et al. (2022) riportano una delezione in OCA2 associata al morph Lavender Albino.",
      }),
      recessiveGene({
        symbol: "TYRP1", name: "TYRP1 · Ultramel", locusSymbol: "ULM", morph: "Ultramel", alleleSymbol: "ulm",
        description: "Brown et al. (2022) riportano una variante missenso e una possibile delezione in TYRP1 associate a Ultramel.",
      }),
      recessiveGene({
        symbol: "TFEC", name: "TFEC · Piebald candidate", locusSymbol: "PIE", morph: "Piebald", alleleSymbol: "pie",
        description: "Lo studio su Piebald identifica una variante candidata in TFEC. L'associazione è una base di catalogazione, non una conferma del genotipo del singolo animale.",
      }),
    ],
  },
  {
    id: "leopard-gecko",
    name: "Gecko leopardino · Leopard Gecko",
    scientificName: "Eublepharis macularius",
    aliases: ["leopard gecko", "gecko leopardino", "geco leopardino", "geco leopard"],
    description: {
      it: "Tre linee Albino distinte, il morph Mack Snow e tre loci recessivi comunemente gestiti nella selezione del gecko leopardino.",
      en: "Three distinct Albino lines, the Mack Snow morph and three recessive loci commonly tracked in leopard gecko breeding.",
    },
    evidence: {
      it: "Le tre linee Albino sono descritte come recessive e non compatibili tra loro nei test di incrocio pubblicati; PAX7 è stato associato al morph Super Snow.",
      en: "The three Albino lines have been described as recessive and non-complementing in published breeding tests; PAX7 has been associated with the Super Snow morph.",
    },
    caveats: {
      it: "Tremper, Bell e Rainwater sono tre linee separate: non vanno inserite nello stesso locus. Blizzard, Eclipse e Murphy Patternless sono modelli di allevamento, non identificazioni molecolari. I caratteri line-bred/poligenici non sono inclusi. Enigma e Lemon Frost sono esclusi dal pacchetto iniziale per le note problematiche di benessere associate.",
      en: "Tremper, Bell and Rainwater are separate lines and must not be entered as one locus. Blizzard, Eclipse and Murphy Patternless are breeder models, not molecular identifications. Line-bred/polygenic traits are not included. Enigma and Lemon Frost are excluded from this starter pack because of reported welfare concerns.",
    },
    sources: [
      { title: "Beaudier et al. (2025), Genetics — Candidate genes underlying hypomelanistic morphs in squamates", url: "https://doi.org/10.1093/genetics/iyaf236" },
      { title: "Gamble et al. — Leopard gecko albino strains and tyrosinase", url: "https://www.geckoevolution.org/publications/Gamble_etal_2006_Tyrosinase.pdf" },
      { title: "Ullate-Agote & Tzika (2024), PNAS — PAX7 and the Mack/Super Snow morph", url: "https://doi.org/10.1073/pnas.2400486121" },
      { title: "ReptiDex — Leopard gecko morph reference (breeder-reported traits)", url: "https://reptidex.com/genetics/leopard-gecko" },
      { title: "Szydłowski et al. (2020), Scientific Reports — Lemon Frost and iridophoroma", url: "https://www.nature.com/articles/s41598-020-62828-9" },
      { title: "Krönke (2023), SSRN — Enigma syndrome discussion paper (not peer-reviewed)", url: "https://papers.ssrn.com/sol3/papers.cfm?abstract_id=4626177" },
    ],
    genes: [
      recessiveGene({
        symbol: "TYR", name: "TYR · Tremper Albino", locusSymbol: "TRE", morph: "Tremper Albino", alleleSymbol: "tre",
        description: "Beaudier et al. (2025) identificano una mutazione missenso candidata in TYR per la linea Tremper. L'associazione non sostituisce un test del singolo animale.",
      }),
      recessiveGene({
        symbol: "OCA2", name: "OCA2 · Bell Albino", locusSymbol: "BEL", morph: "Bell Albino", alleleSymbol: "bel",
        description: "Beaudier et al. (2025) identificano una mutazione candidata in OCA2 per la linea Bell. Il locus resta distinto dalle altre linee Albino.",
      }),
      recessiveGene({
        symbol: "SLC24A5", name: "SLC24A5 · Rainwater Albino", locusSymbol: "RW", morph: "Rainwater Albino", alleleSymbol: "rw",
        description: "Beaudier et al. (2025) identificano una mutazione candidata in SLC24A5 per la linea Rainwater, distinta dalle altre linee Albino.",
      }),
      {
        symbol: "PAX7",
        name: "PAX7 · Mack Snow",
        description: "PAX7 è stato associato alla perdita di xantofori e iridofori osservata nel morph Super Snow.",
        locus: {
          symbol: "MACK",
          name: "Mack Snow",
          inheritanceMode: "incomplete_dominant",
          description: "Modello a dominanza incompleta: una copia produce Mack Snow, due copie producono Super Snow.",
          phenotypeRules: {
            "WT|WT": "Non visuale",
            "WT|ms": "Mack Snow",
            "ms|ms": "Super Snow",
          },
          alleles: [
            referenceAllele(),
            { symbol: "ms", name: "Mack Snow", description: "Allele associato al morph Mack Snow.", isReference: false },
          ],
        },
      },
      recessiveGene({
        symbol: "BLZ", name: "Blizzard morph locus", locusSymbol: "BLZ", morph: "Blizzard", alleleSymbol: "blz",
        description: "Modello recessivo comunemente adottato dagli allevatori; la base molecolare non è specificata in questo pacchetto.",
      }),
      recessiveGene({
        symbol: "ECL", name: "Eclipse morph locus", locusSymbol: "ECL", morph: "Eclipse", alleleSymbol: "ecl",
        description: "Modello recessivo comunemente adottato dagli allevatori; non equivale a una diagnosi molecolare.",
      }),
      recessiveGene({
        symbol: "MP", name: "Murphy Patternless morph locus", locusSymbol: "MP", morph: "Murphy Patternless", alleleSymbol: "mp",
        description: "Modello recessivo comunemente adottato dagli allevatori; non equivale a una diagnosi molecolare.",
      }),
    ],
  },
  {
    id: "corn-snake",
    name: "Serpente del grano · Corn Snake",
    scientificName: "Pantherophis guttatus",
    aliases: ["corn snake", "serpente del grano", "serpente del mais", "elaphe guttata"],
    description: {
      it: "Sei loci recessivi di base per il corn snake: Amelanistic, Anerythristic A, Charcoal, Caramel, Hypomelanistic e Diffused.",
      en: "Six foundational recessive loci for corn snakes: Amelanistic, Anerythristic A, Charcoal, Caramel, Hypomelanistic and Diffused.",
    },
    evidence: {
      it: "Modelli di allevamento ampiamente documentati nella letteratura specialistica di settore; per diverse voci i simboli sono identificativi del modello e non nomi di geni molecolari. La mappatura molecolare non è disponibile o non è inclusa per ogni voce.",
      en: "Breeding models widely documented in specialist husbandry references; for several entries the symbols identify the breeder model and are not molecular gene names. Molecular mapping is unavailable or not included for every entry.",
    },
    caveats: {
      it: "Il pacchetto non modella serie alleliche come Motley/Stripe né Ultra/Ultramel, linkage o interazioni tra morph. Snow, Ghost e Blizzard sono combinazioni di loci, non geni autonomi. Per evitare risultati fuorvianti vengono preinstallati solo loci singoli.",
      en: "This pack does not model allelic series such as Motley/Stripe or Ultra/Ultramel, linkage or morph interactions. Snow, Ghost and Blizzard are combinations of loci, not standalone genes. Only single loci are installed to avoid misleading predictions.",
    },
    sources: [
      { title: "ReptiDex — Corn snake morphs and inheritance", url: "https://reptidex.com/genetics/corn-snake" },
      { title: "APES CareBase — Corn snake pattern and compound morphs", url: "https://carebase.apes.org.uk/books/snakes/page/corn-snake-pantherophis-guttatus" },
      { title: "Beaudier et al. (2025), Genetics — Hypomelanistic morph in corn snakes", url: "https://doi.org/10.1093/genetics/iyaf236" },
    ],
    genes: [
      recessiveGene({
        symbol: "AMEL", name: "Amelanistic morph locus", locusSymbol: "AMEL", morph: "Amelanistic", alleleSymbol: "am",
        description: "Morph recessivo comunemente chiamato Amel o Albino. Ultra non è incluso perché richiede la gestione di una relazione allelica distinta.",
      }),
      recessiveGene({
        symbol: "ANERA", name: "Anerythristic Type A locus", locusSymbol: "ANERA", morph: "Anerythristic Type A", alleleSymbol: "an",
        description: "Modello recessivo per Anery A. Non va confuso con Charcoal (Anerythristic Type B), trattato come locus separato.",
      }),
      recessiveGene({
        symbol: "CHAR", name: "Charcoal · Anerythristic Type B", locusSymbol: "CHAR", morph: "Charcoal", alleleSymbol: "ch",
        description: "Modello recessivo distinto da Anerythristic Type A secondo i test di complementarità riportati nei riferimenti di settore.",
      }),
      recessiveGene({
        symbol: "CARAM", name: "Caramel morph locus", locusSymbol: "CARAM", morph: "Caramel", alleleSymbol: "ca",
        description: "Modello recessivo di allevamento. Intensità e sfumature del fenotipo non sono stimate dal calcolatore.",
      }),
      recessiveGene({
        symbol: "TYR", name: "TYR · Hypomelanistic", locusSymbol: "HYPO", morph: "Hypomelanistic", alleleSymbol: "hy",
        description: "Beaudier et al. (2025) identificano una mutazione regolatoria candidata in TYR associata al morph Hypomelanistic del corn snake.",
      }),
      recessiveGene({
        symbol: "DIFF", name: "Diffused · Bloodred morph locus", locusSymbol: "DIFF", morph: "Diffused", alleleSymbol: "df",
        description: "Modello recessivo per Diffused, spesso chiamato Bloodred. Il grado di diffusione del pattern non è previsto.",
      }),
    ],
  },
];

export function getGeneticStarterPack(packId: string): GeneticStarterPack | undefined {
  return GENETIC_STARTER_PACKS.find((pack) => pack.id === packId);
}

export function getGeneticStarterPackSummaries() {
  return GENETIC_STARTER_PACKS.map((pack) => ({
    id: pack.id,
    name: pack.name,
    scientificName: pack.scientificName,
    aliases: pack.aliases,
    description: pack.description,
    evidence: pack.evidence,
    caveats: pack.caveats,
    sources: pack.sources,
    geneSymbols: pack.genes.map((gene) => gene.symbol),
    geneCount: pack.genes.length,
    locusCount: pack.genes.length,
    alleleCount: pack.genes.reduce((total, gene) => total + gene.locus.alleles.length, 0),
  }));
}

function normalizeSpecies(value: string): string {
  return value.trim().toLocaleLowerCase("it-IT").normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");
}

function speciesGroup(value: string): string {
  const normalized = normalizeSpecies(value);
  const pack = GENETIC_STARTER_PACKS.find((candidate) =>
    [candidate.scientificName, ...candidate.aliases].some((alias) => normalizeSpecies(alias) === normalized),
  );
  return pack?.id ?? normalized;
}

export function sameGeneticSpecies(first: string, second: string): boolean {
  return Boolean(normalizeSpecies(first) && normalizeSpecies(second) && speciesGroup(first) === speciesGroup(second));
}
