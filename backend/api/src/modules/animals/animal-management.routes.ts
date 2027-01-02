import { randomBytes } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../../db/prisma.js";
import { AppError } from "../../errors/app-error.js";
import { requireSession, type AuthContext } from "../auth/session.js";
const uuid=z.string().uuid();
const kinds=["room","rack","shelf","container","structure","aviary","cage","aquarium","tank","home","area"] as const;
const environmentProfileSchema=z.object({
  temperatureMinC:z.coerce.number().min(-20).max(60).nullable().optional(),
  temperatureMaxC:z.coerce.number().min(-20).max(60).nullable().optional(),
  humidityMinPct:z.coerce.number().min(0).max(100).nullable().optional(),
  humidityMaxPct:z.coerce.number().min(0).max(100).nullable().optional(),
  lighting:z.string().trim().max(500).nullable().optional(),
  photoperiodHours:z.coerce.number().min(0).max(24).nullable().optional(),
  notes:z.string().trim().max(2000).nullable().optional(),
}).strict().superRefine((v,ctx)=>{
  if(v.temperatureMinC!=null&&v.temperatureMaxC!=null&&v.temperatureMinC>v.temperatureMaxC)ctx.addIssue({code:"custom",path:["temperatureMaxC"],message:"Maximum temperature cannot be below minimum temperature"});
  if(v.humidityMinPct!=null&&v.humidityMaxPct!=null&&v.humidityMinPct>v.humidityMaxPct)ctx.addIssue({code:"custom",path:["humidityMaxPct"],message:"Maximum humidity cannot be below minimum humidity"});
});
const parse=<T extends z.ZodType>(s:T,v:unknown):z.output<T>=>{const p=s.safeParse(v);if(!p.success)throw new AppError(400,"VALIDATION_ERROR","Request validation failed",{issues:p.error.issues});return p.data;};
const getId=(v:string|string[]|undefined)=>{const x=Array.isArray(v)?v[0]:v;if(!x||!uuid.safeParse(x).success)throw new AppError(400,"INVALID_ID","Invalid identifier");return x;};
const ctx=(r:{locals:Record<string,unknown>})=>r.locals.auth as AuthContext;
const locSchema=z.object({kind:z.enum(kinds),name:z.string().trim().min(1).max(120),parentId:uuid.nullable().optional(),sortOrder:z.number().int().min(-10000).max(10000).default(0),environmentProfile:environmentProfileSchema.nullable().optional()}).strict();
const locationPatchSchema=z.object({name:z.string().trim().min(1).max(120).optional(),sortOrder:z.number().int().min(-10000).max(10000).optional(),isActive:z.boolean().optional(),environmentProfile:environmentProfileSchema.nullable().optional()}).strict();
const moveSchema=z.object({animalIds:z.array(uuid).min(1).max(500),toLocationId:uuid.nullable(),movedAt:z.string().datetime({offset:true}).optional(),reason:z.string().trim().max(500).nullable().optional()}).strict();
const bulkQrSchema=z.object({animalIds:z.array(uuid).min(1).max(500),kind:z.enum(["internal","public"]).default("internal")}).strict();
const savedFilterSchema=z.object({name:z.string().trim().min(1).max(80),filters:z.record(z.string(),z.unknown()).default({})}).strict();
const transferSchema=z.object({
  type:z.enum(["sale","gift","breeder_transfer"]),
  recipientName:z.string().trim().min(1).max(160),
  recipientEmail:z.string().trim().email().max(254).nullable().optional(),
  recipientBreeder:z.string().trim().max(160).nullable().optional(),
  recipientTaxCode:z.string().trim().max(16).nullable().optional(),
  recipientAddress:z.string().trim().max(240).nullable().optional(),
  recipientPostalCode:z.string().trim().max(16).nullable().optional(),
  recipientCity:z.string().trim().max(120).nullable().optional(),
  recipientProvince:z.string().trim().max(80).nullable().optional(),
  recipientPhone:z.string().trim().max(40).nullable().optional(),
  citesAnnex:z.string().trim().max(24).nullable().optional(),
  citesAuthority:z.string().trim().max(160).nullable().optional(),
  citesIssuedAt:z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  citesExpiresAt:z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  originCountry:z.string().trim().max(120).nullable().optional(),
  originDocumentType:z.enum(["birth_notification","cites_certificate","import_permit","purchase_document","previous_declaration","other"]).nullable().optional(),
  originDocumentNumber:z.string().trim().max(160).nullable().optional(),
  originDocumentDate:z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  originAuthority:z.string().trim().max(160).nullable().optional(),
  countryOfProvenance:z.string().trim().max(120).nullable().optional(),
  sourceCode:z.string().trim().max(24).nullable().optional(),
  importPermitNumber:z.string().trim().max(160).nullable().optional(),
  importPermitDate:z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  citesCertificateNumber:z.string().trim().max(160).nullable().optional(),
  citesCertificateDate:z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  purchaseInvoiceNumber:z.string().trim().max(160).nullable().optional(),
  purchaseInvoiceDate:z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  purchaseInvoiceCompany:z.string().trim().max(160).nullable().optional(),
  customsDocumentNumber:z.string().trim().max(160).nullable().optional(),
  customsDocumentDate:z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  transferredAt:z.string().datetime({offset:true}),
  priceCents:z.number().int().nonnegative().max(100000000).nullable().optional(),
  notes:z.string().trim().max(5000).nullable().optional(),
}).strict();
export function createAnimalManagementRouter(){
 const router=Router();
 router.get("/animals/locations",requireSession,async(_q,s)=>{const a=ctx(s);const locations=await prisma.animalLocation.findMany({where:{userId:a.userId},orderBy:[{sortOrder:"asc"},{name:"asc"}],include:{_count:{select:{animals:true,children:true}}}});s.json({locations});});
 router.post("/animals/locations",requireSession,async(q,s)=>{const a=ctx(s),v=parse(locSchema,q.body);let parentKind:string|null=null;if(v.parentId){const p=await prisma.animalLocation.findFirst({where:{id:v.parentId,userId:a.userId},select:{kind:true,isActive:true}});if(!p)throw new AppError(404,"LOCATION_NOT_FOUND","Parent location not found");if(!p.isActive)throw new AppError(409,"LOCATION_INACTIVE","Cannot add a child to an inactive location");parentKind=p.kind;}const expected:Record<string,(string|null)[]>={room:[null,"home"],rack:["room"],shelf:["rack"],container:["shelf"],structure:[null],aviary:["structure"],cage:["aviary"],aquarium:["room"],tank:["aquarium"],home:[null],area:["home"]};if(!expected[v.kind]?.includes(parentKind))throw new AppError(400,"INVALID_LOCATION_HIERARCHY","Invalid location hierarchy for this location type");const location=await prisma.animalLocation.create({data:{...v,environmentProfile:v.environmentProfile===null?Prisma.DbNull:v.environmentProfile as Prisma.InputJsonValue,userId:a.userId}});s.status(201).json({location});});
 router.patch("/animals/locations/:id",requireSession,async(q,s)=>{const a=ctx(s),locationId=getId(q.params.id),v=parse(locationPatchSchema,q.body);if(!Object.keys(v).length)throw new AppError(400,"VALIDATION_ERROR","At least one field is required");const x=await prisma.animalLocation.updateMany({where:{id:locationId,userId:a.userId},data:{...v,environmentProfile:v.environmentProfile===null?Prisma.DbNull:v.environmentProfile as Prisma.InputJsonValue}});if(!x.count)throw new AppError(404,"LOCATION_NOT_FOUND","Location not found");s.json({location:await prisma.animalLocation.findFirst({where:{id:locationId,userId:a.userId}})});});
 router.delete("/animals/locations/:id",requireSession,async(q,s)=>{const a=ctx(s),locationId=getId(q.params.id),l=await prisma.animalLocation.findFirst({where:{id:locationId,userId:a.userId},include:{_count:{select:{children:true,animals:true}}}});if(!l)throw new AppError(404,"LOCATION_NOT_FOUND","Location not found");if(l._count.children||l._count.animals)throw new AppError(409,"LOCATION_NOT_EMPTY","Move its animals and child locations first");await prisma.animalLocation.delete({where:{id:locationId}});s.status(204).send();});
 router.post("/animals/move",requireSession,async(q,s)=>{const a=ctx(s),v=parse(moveSchema,q.body);if(new Set(v.animalIds).size!==v.animalIds.length)throw new AppError(400,"DUPLICATE_ANIMALS","Duplicate IDs");if(v.toLocationId){const target=await prisma.animalLocation.findFirst({where:{id:v.toLocationId,userId:a.userId},include:{parent:{include:{parent:{include:{parent:true}}}}}});if(!target)throw new AppError(404,"LOCATION_NOT_FOUND","Destination not found");const nodes=[target,target.parent,target.parent?.parent,target.parent?.parent?.parent].filter(Boolean) as Array<{isActive:boolean}>;if(nodes.some(node=>!node.isActive))throw new AppError(409,"LOCATION_INACTIVE","Destination or one of its parent locations is inactive");}const count=await prisma.$transaction(async tx=>{const animals=await tx.animal.findMany({where:{id:{in:v.animalIds},userId:a.userId,status:"active"},select:{id:true,locationId:true,category:true}});if(animals.length!==v.animalIds.length)throw new AppError(404,"ANIMALS_NOT_FOUND","One or more active animals were not found");if(v.toLocationId){const target=await tx.animalLocation.findFirst({where:{id:v.toLocationId,userId:a.userId},include:{parent:{include:{parent:{include:{parent:true}}}}}});if(!target)throw new AppError(404,"LOCATION_NOT_FOUND","Destination not found");const nodes=[target,target.parent,target.parent?.parent,target.parent?.parent?.parent].filter(Boolean) as Array<{kind:string;isActive:boolean}>;if(nodes.some(node=>!node.isActive))throw new AppError(409,"LOCATION_INACTIVE","Destination or one of its parent locations is inactive");const chain=nodes.reverse().map(node=>node.kind).join("/");const allowedByCategory:Record<string,string[]>={reptiles:["room","room/rack","room/rack/shelf","room/rack/shelf/container"],birds:["structure","structure/aviary","structure/aviary/cage"],fish:["room","room/aquarium","room/aquarium/tank"],dogs_cats:["home","home/room","home/area"]};if(animals.some(animal=>!(allowedByCategory[animal.category]??[]).includes(chain)))throw new AppError(400,"INVALID_LOCATION_HIERARCHY","Destination does not match every selected animal category");}await tx.animalLocationMove.createMany({data:animals.map(x=>({userId:a.userId,animalId:x.id,fromLocationId:x.locationId,toLocationId:v.toLocationId,movedAt:v.movedAt?new Date(v.movedAt):new Date(),reason:v.reason??null}))});await tx.animal.updateMany({where:{id:{in:v.animalIds},userId:a.userId},data:{locationId:v.toLocationId}});return animals.length;},{isolationLevel:"Serializable"});s.json({movedCount:count});});
 router.get("/animals/:id/location-history",requireSession,async(q,s)=>{const a=ctx(s),animalId=getId(q.params.id);if(!await prisma.animal.findFirst({where:{id:animalId,userId:a.userId},select:{id:true}}))throw new AppError(404,"ANIMAL_NOT_FOUND","Animal not found");const moves=await prisma.animalLocationMove.findMany({where:{animalId,userId:a.userId},orderBy:{movedAt:"desc"},take:200,include:{fromLocation:true,toLocation:true}});s.json({moves});});
 router.post("/animals/qr/bulk",requireSession,async(q,s)=>{
  const a=ctx(s),v=parse(bulkQrSchema,q.body);
  if(new Set(v.animalIds).size!==v.animalIds.length)throw new AppError(400,"DUPLICATE_ANIMALS","Duplicate animal IDs are not allowed");
  const items=await prisma.$transaction(async tx=>{
    const animals=await tx.animal.findMany({
      where:{id:{in:v.animalIds},userId:a.userId,status:"active"},
      select:{
        id:true,name:true,identifier:true,species:true,morph:true,sex:true,birthDate:true,qrToken:true,photoKey:true,
        publicShare:{select:{slug:true,isEnabled:true,revokedAt:true,visibleFields:true,publicDescription:true}}
      }
    });
    if(animals.length!==v.animalIds.length)throw new AppError(404,"ANIMALS_NOT_FOUND","One or more active animals were not found");
    if(v.kind==="public"){
      const unavailable=animals.filter(animal=>!animal.publicShare||!animal.publicShare.isEnabled||animal.publicShare.revokedAt!==null||!animal.publicShare.slug);
      if(unavailable.length)throw new AppError(409,"PUBLIC_QR_UNAVAILABLE","A public QR can be printed only for animals with an active public profile",{animalIds:unavailable.map(animal=>animal.id)});
    }
    const tokens=new Map<string,string>();
    if(v.kind==="internal"){
      for(const animal of animals){
        let token=animal.qrToken;
        if(!token){
          const candidate=randomBytes(24).toString("base64url");
          const updated=await tx.animal.updateMany({where:{id:animal.id,userId:a.userId,qrToken:null},data:{qrToken:candidate}});
          if(updated.count===1)token=candidate;
          else token=(await tx.animal.findFirst({where:{id:animal.id,userId:a.userId},select:{qrToken:true}}))?.qrToken??null;
        }
        if(!token)throw new AppError(409,"QR_TOKEN_UNAVAILABLE","An internal QR token could not be created");
        tokens.set(animal.id,token);
      }
    }
    const byId=new Map(animals.map(animal=>[animal.id,animal]));
    return v.animalIds.map(animalId=>{
      const animal=byId.get(animalId)!;
      const share=animal.publicShare;
      const visibleFields=share&&Array.isArray(share.visibleFields)
        ? share.visibleFields.filter((field):field is string=>typeof field==="string")
        : [];
      return {
        animalId:animal.id,name:animal.name,identifier:animal.identifier,species:animal.species,morph:animal.morph,
        sex:animal.sex,birthDate:animal.birthDate,
        path:v.kind==="public"?"/public/animals/"+share!.slug:"/animals/qr/"+tokens.get(animal.id),
        ...(v.kind==="public"?{visibleFields,publicDescription:share!.publicDescription,photoAvailable:Boolean(animal.photoKey)}: {})
      };
    });
  },{maxWait:5000,timeout:15000});
  s.setHeader("Cache-Control","private, no-store");
  s.status(200).json({kind:v.kind,items});
 });
 router.get("/animals/:id/internal-qr",requireSession,async(q,s)=>{const a=ctx(s),animalId=getId(q.params.id);let animal=await prisma.animal.findFirst({where:{id:animalId,userId:a.userId},select:{id:true,qrToken:true}});if(!animal)throw new AppError(404,"ANIMAL_NOT_FOUND","Animal not found");if(!animal.qrToken){const token=randomBytes(24).toString("base64url");try{animal=await prisma.animal.update({where:{id:animalId},data:{qrToken:token},select:{id:true,qrToken:true}});}catch{animal=await prisma.animal.findFirst({where:{id:animalId,userId:a.userId},select:{id:true,qrToken:true}});}}s.json({animalId:animal!.id,token:animal!.qrToken,path:"/animals/qr/"+animal!.qrToken});});
 router.get("/animals/qr/:token",requireSession,async(q,s)=>{const a=ctx(s),token=typeof q.params.token==="string"?q.params.token:"";if(!/^[A-Za-z0-9_-]{32}$/.test(token))throw new AppError(404,"ANIMAL_NOT_FOUND","Animal not found");const animal=await prisma.animal.findFirst({where:{qrToken:token,userId:a.userId},select:{id:true,name:true,identifier:true,species:true,morph:true,sex:true,status:true,location:{select:{id:true,name:true,kind:true,parent:{select:{name:true,kind:true,parent:{select:{name:true,kind:true}}}}}}}});if(!animal)throw new AppError(404,"ANIMAL_NOT_FOUND","Animal not found");s.json({animal});});
 router.get("/animals/filters",requireSession,async(_q,s)=>{const a=ctx(s);s.json({filters:await prisma.savedAnimalFilter.findMany({where:{userId:a.userId},orderBy:{updatedAt:"desc"}})});});
 router.post("/animals/filters",requireSession,async(q,s)=>{const a=ctx(s),v=parse(savedFilterSchema,q.body);const filter=await prisma.savedAnimalFilter.upsert({where:{userId_name:{userId:a.userId,name:v.name}},create:{...v,filters:v.filters as never,userId:a.userId},update:{filters:v.filters as never}});s.status(201).json({filter});});
 router.delete("/animals/filters/:id",requireSession,async(q,s)=>{const a=ctx(s),x=await prisma.savedAnimalFilter.deleteMany({where:{id:getId(q.params.id),userId:a.userId}});if(!x.count)throw new AppError(404,"FILTER_NOT_FOUND","Saved filter not found");s.status(204).send();});
 router.post("/animals/:id/transfers",requireSession,async(q,s)=>{
  const a=ctx(s),animalId=getId(q.params.id),v=parse(transferSchema,q.body);
  const transfer=await prisma.$transaction(async tx=>{
    const animal=await tx.animal.findFirst({
      where:{id:animalId,userId:a.userId,status:"active"},
      include:{identifiers:true,birdProfile:true,speciesCatalog:true},
    });
    if(!animal)throw new AppError(404,"ANIMAL_NOT_FOUND","Active animal not found");

    const citesNumber=animal.birdProfile?.citesNumber
      ?? animal.identifiers.find((identifier)=>identifier.identifierType==="cites")?.value
      ?? null;
    const isCites=Boolean(citesNumber?.trim());
    let citesDeclaration: Prisma.InputJsonValue | typeof Prisma.DbNull = Prisma.DbNull;

    if(isCites){
      const user=await tx.user.findUnique({
        where:{id:a.userId},
        select:{displayName:true,email:true,breederProfile:true},
      });
      const profile=user?.breederProfile;
      const requiredSellerFields: Array<[string,string|null|undefined]> = [
        ["fullName",profile?.fullName],
        ["taxCode",profile?.taxCode],
        ["address",profile?.address],
        ["postalCode",profile?.postalCode],
        ["city",profile?.city],
        ["province",profile?.province],
        ["phone",profile?.phone],
      ];
      const missingSellerFields=requiredSellerFields.filter(([,value])=>!value?.trim()).map(([field])=>field);
      if(!user || !profile || missingSellerFields.length){
        throw new AppError(409,"BREEDER_PROFILE_INCOMPLETE","Complete the breeder profile before recording a CITES transfer",{missingFields:missingSellerFields});
      }

      const requiredRecipientFields: Array<[string,string|null|undefined]> = [
        ["taxCode",v.recipientTaxCode],
        ["address",v.recipientAddress],
        ["postalCode",v.recipientPostalCode],
        ["city",v.recipientCity],
        ["province",v.recipientProvince],
      ];
      const missingRecipientFields=requiredRecipientFields.filter(([,value])=>!value?.trim()).map(([field])=>field);
      if(missingRecipientFields.length){
        throw new AppError(400,"CITES_RECIPIENT_DATA_REQUIRED","Complete the recipient details for the CITES declaration",{missingFields:missingRecipientFields});
      }

      const clean=(value:string|null|undefined)=>value?.trim()||null;
      const asIsoDate=(value:Date|null|undefined)=>value?value.toISOString().slice(0,10):null;
      const markings=animal.identifiers
        .filter((identifier)=>["microchip","ring","individual"].includes(identifier.identifierType))
        .map((identifier)=>({type:identifier.identifierType,value:identifier.value}));
      const declaration={
        version:1,
        generatedAt:new Date().toISOString(),
        transferType:v.type,
        transferredAt:new Date(v.transferredAt).toISOString(),
        seller:{
          fullName:profile.fullName,
          taxCode:profile.taxCode,
          address:profile.address,
          postalCode:profile.postalCode,
          city:profile.city,
          province:profile.province,
          phone:profile.phone,
          email:user.email,
          breederName:clean(profile.breederName),
          facilityAddress:clean(profile.facilityAddress),
        },
        recipient:{
          fullName:v.recipientName,
          taxCode:clean(v.recipientTaxCode),
          address:clean(v.recipientAddress),
          postalCode:clean(v.recipientPostalCode),
          city:clean(v.recipientCity),
          province:clean(v.recipientProvince),
          phone:clean(v.recipientPhone),
          email:clean(v.recipientEmail),
          breederName:clean(v.recipientBreeder),
        },
        animal:{
          id:animal.id,
          name:animal.name,
          species:animal.species,
          commonName:animal.speciesCatalog?.commonName??null,
          sex:animal.sex,
          morph:animal.morph,
          birthDate:asIsoDate(animal.birthDate),
          markings,
          citesNumber,
          citesAnnex:clean(v.citesAnnex)??animal.birdProfile?.citesAnnex??null,
          citesAuthority:clean(v.citesAuthority)??animal.birdProfile?.citesAuthority??null,
          citesIssuedAt:v.citesIssuedAt??asIsoDate(animal.birdProfile?.citesIssuedAt),
          citesExpiresAt:v.citesExpiresAt??asIsoDate(animal.birdProfile?.citesExpiresAt),
          originType:animal.originType,
          originScope:animal.originScope,
          originPlace:animal.originPlace,
          previousOwner:animal.previousOwner,
          previousBreeder:animal.previousBreeder,
          originDescription:animal.originDescription,
        },
        provenance:{
          country:clean(v.originCountry)??clean(animal.originPlace),
          countryOfProvenance:clean(v.countryOfProvenance),
          sourceCode:clean(v.sourceCode),
          documentType:v.originDocumentType??null,
          documentNumber:clean(v.originDocumentNumber),
          documentDate:v.originDocumentDate??null,
          authority:clean(v.originAuthority),
          importPermitNumber:clean(v.importPermitNumber),
          importPermitDate:v.importPermitDate??null,
          citesCertificateNumber:clean(v.citesCertificateNumber)??clean(citesNumber),
          citesCertificateDate:v.citesCertificateDate??asIsoDate(animal.birdProfile?.citesIssuedAt),
          purchaseInvoiceNumber:clean(v.purchaseInvoiceNumber),
          purchaseInvoiceDate:v.purchaseInvoiceDate??null,
          purchaseInvoiceCompany:clean(v.purchaseInvoiceCompany),
          customsDocumentNumber:clean(v.customsDocumentNumber),
          customsDocumentDate:v.customsDocumentDate??null,
        },
      };
      citesDeclaration=declaration as Prisma.InputJsonValue;
    }

    const t=await tx.animalTransfer.create({
      data:{
        userId:a.userId,
        animalId,
        transferType:v.type,
        recipientName:v.recipientName,
        recipientEmail:v.recipientEmail??null,
        recipientBreeder:v.recipientBreeder??null,
        transferredAt:new Date(v.transferredAt),
        priceCents:v.priceCents==null?null:BigInt(v.priceCents),
        notes:v.notes??null,
        citesDeclaration,
      },
    });
    if(v.type==="sale"&&v.priceCents!=null&&v.priceCents>0){
      await tx.financeEntry.create({
        data:{
          userId:a.userId,
          animalId,
          entryType:"income",
          occurredOn:new Date(v.transferredAt.slice(0,10)+"T00:00:00.000Z"),
          amountCents:BigInt(v.priceCents),
          currency:"EUR",
          category:"Vendita",
          description:"Vendita "+animal.name+(animal.identifier?" ("+animal.identifier+")":"")+" a "+v.recipientName,
          sourceTransferId:t.id,
        },
      });
    }
    if(animal.locationId){
      await tx.animalLocationMove.create({
        data:{userId:a.userId,animalId,fromLocationId:animal.locationId,toLocationId:null,movedAt:new Date(v.transferredAt),reason:"Animal ceded or transferred"},
      });
    }
    await tx.animal.update({where:{id:animalId},data:{status:v.type==="sale"?"sold":"transferred",locationId:null}});
    return t;
  },{isolationLevel:"Serializable"});
  s.status(201).json({transfer:{...transfer,priceCents:transfer.priceCents?.toString()??null}});
 });

 router.get("/animals/:id/transfers",requireSession,async(q,s)=>{
  const a=ctx(s),animalId=getId(q.params.id);
  const animal=await prisma.animal.findFirst({
    where:{id:animalId,userId:a.userId},
    include:{identifiers:true,birdProfile:true,speciesCatalog:true},
  });
  if(!animal)throw new AppError(404,"ANIMAL_NOT_FOUND","Animal not found");
  const transfers=await prisma.animalTransfer.findMany({
    where:{animalId,userId:a.userId},
    orderBy:{transferredAt:"desc"},
  });
  const citesNumber=animal.birdProfile?.citesNumber
    ?? animal.identifiers.find((identifier)=>identifier.identifierType==="cites")?.value
    ?? null;
  s.json({
    animal:{
      id:animal.id,
      name:animal.name,
      species:animal.species,
      commonName:animal.speciesCatalog?.commonName??null,
      sex:animal.sex,
      morph:animal.morph,
      birthDate:animal.birthDate,
      isCites:Boolean(citesNumber?.trim()),
      citesNumber,
      citesAnnex:animal.birdProfile?.citesAnnex??null,
      citesAuthority:animal.birdProfile?.citesAuthority??null,
      citesIssuedAt:animal.birdProfile?.citesIssuedAt??null,
      citesExpiresAt:animal.birdProfile?.citesExpiresAt??null,
      originType:animal.originType,
      originScope:animal.originScope,
      originPlace:animal.originPlace,
      originDescription:animal.originDescription,
      markings:animal.identifiers
        .filter((identifier)=>["microchip","ring","individual"].includes(identifier.identifierType))
        .map((identifier)=>({type:identifier.identifierType,value:identifier.value})),
    },
    transfers:transfers.map(t=>({...t,priceCents:t.priceCents?.toString()??null})),
  });
 });
 return router;
}
