# Project Structure

## Overview

The project is a React-based todo and time tracking application built with TypeScript, Vite, and TailwindCSS. Data is stored in server-side CouchDB and accessed from the browser over REST APIs.

```
├── src/                  # Source code
│   ├── api/              # API and data version migration logic
│   ├── components/       # React components
│   ├── types/            # TypeScript type definitions
│   ├── utils/            # Utility functions
│   ├── eddo.css          # Main CSS file
│   ├── eddo.tsx          # Main application component
│   ├── index.tsx         # Application entry point
├── public/               # Static assets
└── dist/                 # Build output directory
```