import {CARRIAGE,TRAIN_CARRIAGES} from '../map3d/trainShape';

/**
 * The Atlas Loop train's carriages inside (TrainRide.tsx), laid out inside the very shell the map draws outside
 * (map3d/trainShape.ts). Map units, in each carriage's own frame: floor at CARRIAGE.floorY, forward +z, the open
 * cutaway side +x (the camera's side), windows on both sides in the shell's window band.
 *
 * The carriage is a lounge car: four seats abreast in facing pairs with a table between them, a central aisle, luggage
 * racks under the far windows and the door vestibule where the outside's doors are. People are drawn at the size the
 * window band fits (a seated head sits in it), as the city's figures are, not to a real metre scale.
 */
export interface TrainSeat {x:number;z:number;/** Facing +z (1) or -z (-1). */face:1|-1}
/** A standing figure's height inside, in map units. */
export const PERSON_H=.26;
/** Seat cushion top above the cabin floor. */
export const SEAT_H=.09;
/** Seat columns across the carriage (two each side of the aisle) and the facing-pair rows along it. */
const COLS=[-.17,-.075,.075,.17];
/** Rows clear of the door vestibule (CARRIAGE.doorZ +- half the door) and the gangway ends. */
export const SEAT_ROWS:{z:number;face:1|-1}[]=[{z:-.4,face:1},{z:-.27,face:-1},{z:-.14,face:1},{z:-.01,face:-1},{z:.47,face:-1}];
export const TRAIN_SEATS:TrainSeat[]=SEAT_ROWS.flatMap(r=>COLS.map(x=>({x,z:r.z,face:r.face})));
/** Tables between the facing pairs, one each side of the aisle. */
export const TRAIN_TABLES:{x:number;z:number}[]=[-.335,-.075].flatMap(z=>[-.122,.122].map(x=>({x,z})));
/** Where the door vestibule is along the carriage, and its half-length. */
export const VESTIBULE={z:CARRIAGE.doorZ+CARRIAGE.doorW/2,half:CARRIAGE.doorW/2+.01};
/** Half the cabin's inside width (the shell's half-width less its wall). */
export const innerHalfWidth=()=>CARRIAGE.width/2-.02;
/** Unnamed riders: the map shows two in each carriage while its riders are aboard. */
export const UNNAMED_PER_CARRIAGE=2;
export {TRAIN_CARRIAGES};
