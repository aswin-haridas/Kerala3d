import * as shapes from '../geometry/shapes.js';
import * as batches from '../render/batch.js';
import { heightAt } from './mapData.js';

// The shared shape and batch helpers, standing on this map's land.
export const drape = (geometry) => shapes.drape(geometry, heightAt);
export const drapeArea = (geometry) => shapes.drapeArea(geometry, heightAt);
export const addSpread = (scene, geometries, material, options) => shapes.addSpread(scene, geometries, material, { ...options, heightAt });
export const createBatch = (geometry, material, options) => batches.createBatch(geometry, material, { ...options, heightAt });
