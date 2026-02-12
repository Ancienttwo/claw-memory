#!/usr/bin/env node
import { getDB } from './lib.js';

const db = getDB();
const context = db.assembleContext();

if (context.trim()) {
  console.log(context);
} else {
  console.log('No memory context available yet. Use `remember` to store memories.');
}
