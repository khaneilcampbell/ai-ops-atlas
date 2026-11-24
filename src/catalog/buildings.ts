import {financialBrand,FINANCIAL_BRANDS,financialInteriorKey} from "../views/map3d/financialBrands";
import {BOH_INTERIOR_ROOMS,BOH_NAME,SUPPLIER_HUB_NAME,SUPPLIER_HUB_ROOMS} from "../views/map3d/businessHqPlan";
import {FINANCIAL_BUILDINGS} from "../views/map3d/financialPlan";
import {AIRPORT_BUILDINGS} from "../views/map3d/airportBuildings";
/** Shared building identity for the inspector and its prepared interior spaces. */
export const BUILDING_INTERIORS:Record<string,{accent:string;subtitle:string;rooms:string[]}>={
  "Atlas Hills":{accent:"#d0ad69",subtitle:"PRIVATE ESTATE · PLANNED",rooms:["Living lounge","Dining room","Guest suite","Upstairs study"]},
  "Design Studio":{accent:"#00aeb8",subtitle:"DESIGN & CREATIVE PRODUCTION",rooms:["Brand studio","Design production","Creative review","Publishing coordination"]},
  "Payments Office":{accent:"#635bff",subtitle:"PAYMENTS INFRASTRUCTURE",rooms:["Payment operations","Billing coordination","Risk review","Integration studio"]},
};

for(const b of FINANCIAL_BUILDINGS){const brand=financialBrand(b.id);BUILDING_INTERIORS[financialInteriorKey(b.id)]={accent:brand?.accent??"#84b8bf",subtitle:brand?.subtitle??"FINANCIAL DISTRICT · PLANNED",rooms:brand?[...brand.rooms]:["Reception & records","Private review","Planning lounge",`${b.role} study`]};BUILDING_INTERIORS[b.name]=BUILDING_INTERIORS[financialInteriorKey(b.id)];}
// Keep pre-brand interior routes usable without changing stable building IDs.
for(const brand of FINANCIAL_BRANDS){const interior=BUILDING_INTERIORS[financialInteriorKey(brand.id)];for(const name of [brand.legacyName,brand.name,...(brand.formerNames??[])])BUILDING_INTERIORS[name]=interior;}

for(const b of AIRPORT_BUILDINGS)BUILDING_INTERIORS[b.name]={accent:"#83bed2",subtitle:b.agent.toUpperCase(),rooms:[...b.rooms]};

// Business Operations HQ and its annex open with "Enter building" (Khaneil, 2026-11-24): a lobby plus one room a
// floor, from the HQ's concept diagram ground-floor plan (businessHqPlan BOH_INTERIOR_ROOMS, SUPPLIER_HUB_ROOMS).
BUILDING_INTERIORS[BOH_NAME]={accent:"#c9a45a",subtitle:"BUSINESS OPERATIONS · PLANNED",rooms:[...BOH_INTERIOR_ROOMS]};
BUILDING_INTERIORS[SUPPLIER_HUB_NAME]={accent:"#5f9a7c",subtitle:"VENDOR & SUPPLIER HUB · PLANNED",rooms:[...SUPPLIER_HUB_ROOMS,"Supplier review"]};

