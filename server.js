require("dotenv").config();
const express = require("express");
const session = require("express-session");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const bcrypt = require("bcryptjs");
const Database = require("better-sqlite3");
const path = require("path");
const fs = require("fs");

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_DIR = path.join(__dirname, "data");
fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new Database(path.join(DATA_DIR, "restoza.sqlite"));
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
CREATE TABLE IF NOT EXISTS restaurants (
 id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, slug TEXT NOT NULL UNIQUE,
 owner_name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL,
 created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS menu_items (
 id INTEGER PRIMARY KEY AUTOINCREMENT, restaurant_id INTEGER NOT NULL,
 name TEXT NOT NULL, category TEXT DEFAULT 'General', price REAL NOT NULL,
 available INTEGER DEFAULT 1, FOREIGN KEY(restaurant_id) REFERENCES restaurants(id)
);
CREATE TABLE IF NOT EXISTS orders (
 id INTEGER PRIMARY KEY AUTOINCREMENT, restaurant_id INTEGER NOT NULL,
 customer_name TEXT, phone TEXT, order_type TEXT DEFAULT 'takeaway',
 status TEXT DEFAULT 'New', total REAL NOT NULL, items_json TEXT NOT NULL,
 created_at TEXT DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(restaurant_id) REFERENCES restaurants(id)
);
`);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "200kb" }));
app.use(express.urlencoded({ extended: false }));
app.use(session({
 secret: process.env.SESSION_SECRET || "CHANGE_THIS_SECRET_BEFORE_DEPLOYMENT",
 resave: false, saveUninitialized: false,
 cookie: { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 8*60*60*1000 }
}));
app.use("/api", rateLimit({ windowMs: 15*60*1000, limit: 250 }));
app.use(express.static(path.join(__dirname, "public")));

const slugify = s => s.toLowerCase().trim().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,40);
function auth(req,res,next){ if(!req.session.restaurantId) return res.status(401).json({error:"Please log in"}); next(); }
function restaurant(req){ return db.prepare("SELECT id,name,slug,owner_name,email FROM restaurants WHERE id=?").get(req.session.restaurantId); }

app.post("/api/register", async (req,res)=>{
 try {
  const {restaurantName, ownerName, email, password} = req.body;
  if(!restaurantName || !ownerName || !email || !password || password.length < 10)
   return res.status(400).json({error:"Enter all fields. Password must be at least 10 characters."});
  const cleanEmail = String(email).trim().toLowerCase();
  const slug = slugify(restaurantName) + "-" + Math.random().toString(36).slice(2,6);
  const hash = await bcrypt.hash(password, 12);
  const info = db.prepare("INSERT INTO restaurants(name,slug,owner_name,email,password_hash) VALUES(?,?,?,?,?)")
   .run(String(restaurantName).trim(),slug,String(ownerName).trim(),cleanEmail,hash);
  req.session.restaurantId = Number(info.lastInsertRowid);
  res.json({ok:true, restaurant:restaurant(req)});
 } catch(e){ res.status(400).json({error:"Could not create account. Email may already be registered."}); }
});
app.post("/api/login", async (req,res)=>{
 const email = String(req.body.email||"").trim().toLowerCase();
 const row = db.prepare("SELECT * FROM restaurants WHERE email=?").get(email);
 if(!row || !(await bcrypt.compare(String(req.body.password||""),row.password_hash)))
  return res.status(401).json({error:"Email or password is incorrect"});
 req.session.restaurantId=row.id; res.json({ok:true,restaurant:restaurant(req)});
});
app.post("/api/logout",(req,res)=>req.session.destroy(()=>res.json({ok:true})));
app.get("/api/me",auth,(req,res)=>res.json({restaurant:restaurant(req)}));
app.get("/api/menu",auth,(req,res)=>{
 res.json(db.prepare("SELECT * FROM menu_items WHERE restaurant_id=? ORDER BY category,name").all(req.session.restaurantId));
});
app.post("/api/menu",auth,(req,res)=>{
 const {name,category,price}=req.body;
 if(!name || !Number.isFinite(Number(price)) || Number(price)<0) return res.status(400).json({error:"Valid item name and price required"});
 const info=db.prepare("INSERT INTO menu_items(restaurant_id,name,category,price) VALUES(?,?,?,?)")
 .run(req.session.restaurantId,String(name).trim(),String(category||"General").trim(),Number(price));
 res.json({ok:true,id:Number(info.lastInsertRowid)});
});
app.patch("/api/menu/:id",auth,(req,res)=>{
 const item=db.prepare("SELECT id FROM menu_items WHERE id=? AND restaurant_id=?").get(req.params.id,req.session.restaurantId);
 if(!item) return res.status(404).json({error:"Item not found"});
 db.prepare("UPDATE menu_items SET available=? WHERE id=?").run(req.body.available?1:0,item.id);
 res.json({ok:true});
});
app.delete("/api/menu/:id",auth,(req,res)=>{
 db.prepare("DELETE FROM menu_items WHERE id=? AND restaurant_id=?").run(req.params.id,req.session.restaurantId);
 res.json({ok:true});
});
app.post("/api/orders",auth,(req,res)=>{
 const {customerName,phone,orderType,items}=req.body;
 if(!Array.isArray(items)||!items.length) return res.status(400).json({error:"Add at least one item"});
 let total=0, clean=[];
 const get=db.prepare("SELECT id,name,price FROM menu_items WHERE id=? AND restaurant_id=? AND available=1");
 for(const x of items){
  const item=get.get(Number(x.id),req.session.restaurantId), qty=Math.max(1,Math.min(99,Number(x.qty)||1));
  if(!item) return res.status(400).json({error:"A selected menu item is unavailable"});
  total+=item.price*qty; clean.push({id:item.id,name:item.name,price:item.price,qty});
 }
 const info=db.prepare("INSERT INTO orders(restaurant_id,customer_name,phone,order_type,total,items_json) VALUES(?,?,?,?,?,?)")
 .run(req.session.restaurantId,String(customerName||"Walk-in").slice(0,100),String(phone||"").slice(0,30),["dine-in","takeaway","delivery"].includes(orderType)?orderType:"takeaway",total,JSON.stringify(clean));
 res.json({ok:true,orderId:Number(info.lastInsertRowid),total});
});
app.get("/api/orders",auth,(req,res)=>{
 res.json(db.prepare("SELECT * FROM orders WHERE restaurant_id=? ORDER BY id DESC LIMIT 100").all(req.session.restaurantId)
 .map(o=>({...o,items:JSON.parse(o.items_json)})));
});
app.patch("/api/orders/:id",auth,(req,res)=>{
 const status=["New","Preparing","Ready","Completed","Cancelled"].includes(req.body.status)?req.body.status:null;
 if(!status) return res.status(400).json({error:"Invalid status"});
 const r=db.prepare("UPDATE orders SET status=? WHERE id=? AND restaurant_id=?").run(status,req.params.id,req.session.restaurantId);
 if(!r.changes) return res.status(404).json({error:"Order not found"});
 res.json({ok:true});
});
app.get("/api/summary",auth,(req,res)=>{
 const id=req.session.restaurantId;
 const today=db.prepare("SELECT COUNT(*) count, COALESCE(SUM(total),0) sales FROM orders WHERE restaurant_id=? AND date(created_at)=date('now','localtime') AND status!='Cancelled'").get(id);
 const pending=db.prepare("SELECT COUNT(*) count FROM orders WHERE restaurant_id=? AND status IN ('New','Preparing')").get(id);
 res.json({today,pending});
});
app.get("*",(req,res)=>res.sendFile(path.join(__dirname,"public","index.html")));
app.listen(PORT,()=>console.log(`RESTOZA running on port ${PORT}`));
