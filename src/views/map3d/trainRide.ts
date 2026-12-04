/**
 * Riding the Atlas Loop train (Khaneil, 2026-12-04: "add interior design for train and make it able to see inside like
 * the gold private jet"). While "Enter train" is open the map keeps drawing and its camera rides with the train, looking
 * into its open carriages (or out of a window seat). Kept free of heavy imports, like goldJetIds, so the map, the panel
 * and the overlay can share it.
 */
export const TRAIN_NAME = "Atlas Loop train";
/** Office id shared by the "Enter train" button and the interior route. */
export const TRAIN_OFFICE_ID = "skyline-business:Atlas Loop Train";
export type TrainView = "cutaway" | "window";
export const trainRide = { active: false, view: "cutaway" as TrainView, yaw: 0, pitch: 0, zoom: 1 };

/** A carriage on the map this frame: where it is, which way it faces (loopPoint yaw) and its floor height. */
export interface CarriagePose { x: number; y: number; z: number; yaw: number }
/**
 * The train as the map draws it, published each frame by HillsCommunity: the three carriages, whether its unnamed
 * riders are aboard, the station it stands at (-1 moving) and whether it is running (motion on).
 */
export const trainLive: { carriages: CarriagePose[]; riders: boolean; station: number; stationName?: string; moving: boolean } = { carriages: [], riders: false, station: -1, moving: false };
