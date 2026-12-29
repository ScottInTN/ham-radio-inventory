# Ham Radio Inventory

A responsive, photo-first equipment catalog and visual storage locator.

## Stack
- Next.js App Router
- React
- Supabase (Postgres, Auth, Storage)
- Vercel

## Uploading to GitHub
Upload the contents of this project folder to the root of your `ham-radio-inventory` repository.

## Supabase setup
1. Open the Supabase project SQL Editor.
2. Open `supabase/schema.sql` from this repository.
3. Paste the full SQL into a new query and run it.
4. In Project Settings, find the Project URL and publishable API key.

## Environment variables
Add these in Vercel Project Settings → Environment Variables:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`

Use the Supabase publishable key. Never expose a service-role or secret key in frontend code.

## Current status
The first dashboard is a UI preview. Its add-equipment form currently stores temporary data in browser memory only. Supabase persistence, authentication, photo uploads, storage management, and interactive photo hotspots will be implemented in the next development steps.
