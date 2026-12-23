# Architecture

<!-- How the code is organized and why. Updated in the same PR as the code. -->

## Overview

- Rust (`src-tauri/`) owns the window, the tray and every GitHub request. The token never reaches the web page.
- React (`src/`) turns GitHub data into stages and draws the dock.
