export type AnimalSexDto = "male" | "female" | "unknown";
export type AnimalStatusDto = "active" | "sold" | "transferred" | "deceased" | "archived";
export type AnimalCategoryDto = "reptiles" | "fish" | "birds" | "dogs_cats";
export type AnimalDomainProfileDto =
  | { subspecies?: string | null; enclosure?: string | null; brumation?: "not_applicable" | "planned" | "in_progress" | "completed"; feedingType?: "carnivore" | "herbivore" | "omnivore" | "insectivore" | "piscivore" | "frugivore" | "other"; usualPreyType?: string | null; preySize?: string | null; preyWeightG?: number | null; feedingNotes?: string | null; seasonalNotes?: string | null; reptileVeterinarian?: string | null; reptileClinic?: string | null; reptileVetPhone?: string | null; reptileVetEmail?: string | null; knownHealthIssues?: string | null; healthNotes?: string | null }
  | { commonName?: string | null; aquariumId?: string | null; waterType?: "freshwater" | "saltwater" | "brackish"; temperament?: string | null; maxSizeCm?: number | null; shoaling?: boolean; diet?: string | null; compatibilityNotes?: string | null }
  | { aviaryId?: string | null; diet?: string | null; tameness?: "wild" | "socialized" | "tame"; flightStatus?: "full_flight" | "clipped" | "unknown"; behavioralNotes?: string | null; avianVeterinarian?: string | null; avianClinic?: string | null; avianVetPhone?: string | null; avianVetEmail?: string | null; knownHealthIssues?: string | null; vaccinationNotes?: string | null; healthNotes?: string | null }
  | { animalType?: "dog" | "cat"; breed?: string | null; veterinarianName?: string | null; veterinaryClinic?: string | null; veterinaryPhone?: string | null; veterinaryEmail?: string | null; veterinaryAddress?: string | null; allergies?: string | null; chronicConditions?: string | null; sterilized?: boolean; vaccinationStatus?: "unknown" | "not_up_to_date" | "up_to_date"; coatColor?: string | null; indoorOutdoor?: "indoor" | "outdoor" | "both"; activityLevel?: "low" | "moderate" | "high"; size?: "toy" | "small" | "medium" | "large" | "giant"; socialization?: string | null; trainingAndEducation?: string | null; behavioralNeeds?: string | null; habitualFood?: string | null; otherAnimalCohabitation?: string | null; litterHabits?: string | null; feedingHabits?: string | null; weightKg?: number | null };

export type AnimalIdentifierTypeDto = "internal_code" | "microchip" | "ring" | "cites" | "individual";
export interface AnimalIdentifierDto {
  id: string;
  identifierType: AnimalIdentifierTypeDto;
  value: string;
  note: string | null;
}
export interface AnimalMeasurementDto {
  id: string;
  measurementType: "length" | "height" | "wingspan" | "tail_length" | "body_length" | "other";
  value: number;
  unit: "mm" | "cm" | "m";
  measuredAt: string;
  notes: string | null;
}
export interface SpeciesSuggestionDto {
  id: string;
  scientificName: string;
  commonName: string;
  category: "reptiles" | "birds" | "fish";
  synonyms: Array<{ name: string }>;
}

export interface AnimalPopulationOriginDto {
  id: string;
  convertedAt: string;
  population: { id: string; aquariumId: string; speciesKey: string; commonName: string | null; scientificName: string | null; aquarium?: { id: string; name: string } };
}

export interface AnimalDto {
  id: string;
  name: string;
  identifier: string | null;
  identifiers?: AnimalIdentifierDto[];
  species: string;
  speciesId?: string | null;
  category: AnimalCategoryDto;
  domainProfile: AnimalDomainProfileDto | null;
  sex: AnimalSexDto;
  morph: string | null;
  motherAnimalId?: string | null;
  fatherAnimalId?: string | null;
  motherDescription?: string | null;
  fatherDescription?: string | null;
  originOffspringBatchId?: string | null;
  originClutchId?: string | null;
  populationOrigin?: AnimalPopulationOriginDto | null;
  mother?: Pick<AnimalDto, "id" | "name" | "morph" | "sex"> | null;
  father?: Pick<AnimalDto, "id" | "name" | "morph" | "sex"> | null;
  geneticsNotes: string | null;
  birthDate: string | null;
  birthDateEstimated: boolean;
  acquiredDate: string | null;
  collectionEntryDate?: string | null;
  originType?: string | null;
  originScope?: "internal" | "external" | null;
  originPlace?: string | null;
  previousOwner?: string | null;
  originDescription: string | null;
  previousBreeder: string | null;
  locationLabel: string | null;
  locationId?: string | null;
  feedingIntervalDays?: number | null;
  status: AnimalStatusDto;
  notes: string | null;
  photoUrl?: string | null;
  hasWeightMeasurement?: boolean;
  hasFeedingRecord?: boolean;
  hasDocuments?: boolean;
  hasGeneticTraits?: boolean;
  createdAt: string;
  updatedAt: string;
  archivedAt?: string | null;
}

export interface WeightDto {
  id: string;
  animalId: string;
  measuredAt: string;
  weightG: number;
  notes: string | null;
  createdAt?: string;
}

export interface ShedDto {
  id: string;
  animalId: string;
  occurredAt: string;
  outcome: "complete" | "partial" | "unknown";
  notes: string | null;
}

export interface AnimalNoteDto {
  id: string;
  animalId: string;
  occurredAt: string;
  title: string | null;
  category: string;
  body: string;
}

export type CareRecordDto = WeightDto | ShedDto | AnimalNoteDto;

export interface AnimalDocumentDto {
  id: string;
  animalId: string | null;
  originalFilename: string;
  category: string | null;
  createdAt: string;
}

export interface GeneticTraitSourceAnimalDto {
  id: string;
  name: string;
  identifier: string | null;
  species: string;
}

export interface GeneticTraitDto {
  id: string;
  animalId: string;
  traitName: string;
  traitValue: string;
  sourceAnimalId: string | null;
  sourceAnimal?: GeneticTraitSourceAnimalDto | null;
  confidenceNote: string | null;
  inheritanceMode?: "autosomal_recessive" | "incomplete_dominant" | "dominant" | "codominant" | null;
  genotype?: string | null;
  locusId?: string | null;
  theoreticalGenotype?: string | null;
  observedPhenotype?: string | null;
  confirmedGenotype?: string | null;
  phenotypeRules?: Record<string, string> | null;
  certainty?: "confirmed" | "visual" | "possible" | "carrier" | "unverified";
}

export interface PublicShareDto {
  id: string;
  animalId: string;
  isEnabled: boolean;
  publicDescription: string | null;
  visibleFields: string[];
  url: string;
}

export interface CitesTransferDeclarationPartyDto {
  fullName: string;
  taxCode: string;
  address: string;
  postalCode: string;
  city: string;
  province: string;
  phone: string | null;
  email: string | null;
  breederName: string | null;
  facilityAddress?: string | null;
}

export interface CitesTransferDeclarationDto {
  version: 1;
  generatedAt: string;
  transferType: "sale" | "gift" | "breeder_transfer" | string;
  transferredAt: string;
  seller: CitesTransferDeclarationPartyDto;
  recipient: CitesTransferDeclarationPartyDto;
  animal: {
    id: string;
    name: string;
    species: string;
    commonName: string | null;
    sex: string;
    morph: string | null;
    birthDate: string | null;
    markings: Array<{ type: string; value: string }>;
    citesNumber: string;
    citesAnnex: string | null;
    citesAuthority: string | null;
    citesIssuedAt: string | null;
    citesExpiresAt: string | null;
    originType: string | null;
    originScope: string | null;
    originPlace: string | null;
    previousOwner: string | null;
    previousBreeder: string | null;
    originDescription: string | null;
  };
  provenance: {
    country: string | null;
    countryOfProvenance: string | null;
    sourceCode: string | null;
    documentType: string | null;
    documentNumber: string | null;
    documentDate: string | null;
    authority: string | null;
    importPermitNumber: string | null;
    importPermitDate: string | null;
    citesCertificateNumber: string | null;
    citesCertificateDate: string | null;
    purchaseInvoiceNumber: string | null;
    purchaseInvoiceDate: string | null;
    purchaseInvoiceCompany: string | null;
    customsDocumentNumber: string | null;
    customsDocumentDate: string | null;
  };
}
