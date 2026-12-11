// IndexedDB for the device's copy (contracts/local-store.md), in memory.
import "fake-indexeddb/auto";

import { configure } from "@testing-library/react";

// The suite runs files in parallel over an in-memory IndexedDB; give async checks time under load.
configure({ asyncUtilTimeout: 3000 });
