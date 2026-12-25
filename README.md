# Premium Store: PostgreSQL / Supabase setup

Yeh project maujooda storefront aur admin panel ka HTML, CSS aur browser JavaScript jaisa tha waisa hi rakhta hai. Backend Express par chalta hai, PostgreSQL ke liye `pg` use karta hai aur product images Supabase Storage mein rakhta hai. `better-sqlite3` ab website chalane ki dependency nahi hai; SQLite se ek baar data lane ke liye alag migration script diya hai.

## Zaroori cheezein

- Node.js 22 ya usse naya aur npm
- Supabase project, PostgreSQL connection string aur server-side Storage service-role key
- Supabase Storage mein `product-images` naam ka **public read** bucket
- SQLite source file aur uske saath original `uploads` folder, agar purana data/images lana hai

## Local setup

1. Is folder mein terminal kholkar dependencies install karein:

   ```sh
   npm ci
   ```

2. `.env.example` ki copy `.env` naam se banayein. `DATABASE_URL`, `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `SUPABASE_URL` aur `SUPABASE_SERVICE_ROLE_KEY` ko apne values se bharein. `.env` ko Git mein add na karein. Service-role key sirf server environment mein rahe; `index.html`, `admin.html`, `script.js` ya `admin.js` mein nahi.

3. Supabase Dashboard ke SQL Editor mein [`supabase/schema.sql`](supabase/schema.sql) ka poora SQL ek baar chalayein. Isse app ki PostgreSQL tables aur indexes banenge.

4. Supabase Storage mein `product-images` bucket banayein aur public read enable karein. Upload permission service role se Express server ke zariye hoti hai; browser ko service-role key nahi milti.

5. App aur automated tests chalayein:

   ```sh
   npm test
   npm start
   ```

6. `http://localhost:3000/` storefront kholein. `http://localhost:3000/api/status` ko `success: true` dena chahiye. Admin login ke liye `.env` ke `ADMIN_USERNAME` aur `ADMIN_PASSWORD` use honge.

## Purane SQLite data aur uploads ko lana

Migration source SQLite file ko read-only kholti hai, PostgreSQL mein data transaction ke andar copy karti hai, aur local `uploads` ki files ko Storage mein copy karke product image links badalti hai. Source database aur local images delete nahi hote. Target PostgreSQL tables mein pehle se data ho to script ruk jaati hai, taaki data overwrite na ho.

1. Pehle upar wale schema setup ko poora karein.
2. Migration chalane wali machine par `.env` mein `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` aur `SUPABASE_STORAGE_BUCKET` set karein.
3. Sirf migration ke liye SQLite reader install karein. Yeh `package.json` mein save nahi hota:

   ```sh
   npm install --no-save --package-lock=false better-sqlite3
   ```

4. SQLite aur uploads ke asli source paths ke saath command chalayein. Supplied backup ke project folder ke liye Windows PowerShell example:

   ```powershell
   npm run migrate:sqlite -- --sqlite "D:\DClothingBusiness-Backup-20261224-162547\PremiumStore-Review\store.db" --uploads "D:\DClothingBusiness-Backup-20261224-162547\PremiumStore-Review\uploads"
   ```

   Script data counts dikhakar result batayegi. Migration se pehle counts check karein; khaali SQLite file ko authoritative source samajhkar migrate na karein. Agar backup ka database access na ho, pehle us file ki readable copy banayein ya sahi source path confirm karein.

5. Migration verify hone ke baad temporary dependency hata dein:

   ```sh
   npm prune
   ```

Migration ke dauran purana `store.db` aur `uploads` folder apni jagah rehte hain. Storage copy fail ho ya database copy fail ho to app data transaction commit nahi hota; wajah theek karke command dobara chalayein. Migration ko chalane ke liye valid Supabase access zaroori hai.

## Render deployment

1. Review project ko apne Git remote par push karein; `.env`, SQLite database, backup folder aur credentials commit na karein.
2. Render mein **New > Web Service** chun kar isi repository/branch ko connect karein.
3. Build command `npm ci` aur Start command `npm start` rakhein. Render runtime ke liye Node.js 22 ya usse naya chunen; `package.json` mein `>=22` set hai.
4. Render service ke Environment page mein yeh variables add karein: `NODE_ENV=production`, `DATABASE_URL`, `DATABASE_SSL=require`, `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET=product-images`, `PG_POOL_MAX=10`, `UPLOAD_DIR=uploads`.
5. Deploy ke baad Render service URL par `/api/status` kholkar PostgreSQL connection aur server startup verify karein. Frontend aur API ek hi Express service se serve hote hain.
6. Supabase bucket mein product upload karke returned public image URL browser mein kholkar check karein. Render local disk ko permanent image store na samjhein; naye uploads Supabase Storage mein jaate hain. Purane `/uploads/...` links fallback ke liye local files mein serve hote hain, isliye legacy files ko Storage migration se copy karna chahiye.

## Test checklist

Automated test command:

```sh
npm test
```

Tests mock PostgreSQL/Storage responses se route, authentication, CRUD, checkout aur migration helper behavior check karte hain. Live Supabase ya Render credential check nahi hai.

Credentials set karne ke baad manual checklist:

- [ ] `/api/status` database ke saath `success: true` deta hai.
- [ ] Storefront khulta hai; category, product modal, cart aur checkout flow ka existing design/behavior theek hai.
- [ ] Naya customer signup/login/logout kar sakta hai; customer account aur order history load hoti hai.
- [ ] Admin login/logout hota hai; product add/edit/delete aur image upload kaam karta hai.
- [ ] Stock available ho to checkout order aur order items bante hain, stock ghatta hai; insufficient stock par order nahi banta.
- [ ] Customer order history aur order ID + phone tracking sahi result dikhate hain.
- [ ] Admin orders dekh sakta hai aur status update kar sakta hai.
- [ ] Supabase Storage mein nayi aur migrated images public URL se khulti hain.
- [ ] Browser network/source mein service-role key nazar nahi aati.

## Compatibility note

Generated README mein diye gaye `DClothingBusinessbackuo1` source ko nahi mila. Integration actual supplied `DClothingBusiness-Backup-20261224-162547` ke `PremiumStore-Review` source ke against ki gayi. Storefront aur admin ke HTML/CSS/JS files backup se match kiye gaye aur is integration mein replace nahi kiye gaye. Is session mein backup ke `store.db` ko read-only open nahi kar paaya; migration se pehle us source ki row counts confirm karein.
