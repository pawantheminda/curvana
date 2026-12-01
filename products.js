/* =====================================================================
   CURVANA & CO — EDIT YOUR SHOP HERE
   ---------------------------------------------------------------------
   This is the ONLY file you need to change to update the shop.
   Tips:
   - Text goes inside "quotes". Keep the commas at the end of lines.
   - Leave something as "" (empty quotes) if you don't have it yet.
     The website will then show a polite "coming soon" note instead.
   - After saving, open index.html in your browser to check it.
   ===================================================================== */


/* ---------- SHOP SETTINGS ---------- */
const SHOP = {
  // WhatsApp number: country code + number, no "+" and no spaces.
  whatsapp: "94713699555",

  // Big photo at the top of the home page.
  // Put the photo in the "images" folder with this exact file name.
  // "alt" = a short description of the photo for blind visitors and Google.
  //         Describe what is actually in the photo once you add it.
  heroImage:  { src: "images/hero.jpg",  alt: "Model wearing a smart-casual outfit from the new Curvana & Co collection" },

  // Photo in the "Our story" section on the home page.
  storyImage: { src: "images/story.jpg", alt: "Curvana & Co pieces styled together, showing the brand's ivory, chocolate and olive palette" }
};


/* ---------- PRODUCTS ----------
   Each product is one block between { and }. To add a product, copy a
   whole block (from { to },) and change the details.

   id           : short web name, lowercase with dashes, no spaces. Must be
                  different for every product. Used in the page link,
                  e.g. product.html?id=shirt-dress
   name         : product name
   category     : one of  Dresses, Shirts, Tops, Co-ords
   colour       : colour name. If a style comes in 2 colours, make 2 products.
   price        : price in rupees, numbers only, e.g. 4950
                  Leave "" to show "Price on request".
   sizes        : sizes IN STOCK. Remove a size when it sells out.
                  Use [] if the whole product is sold out.
   isNew        : true shows a NEW label, false hides it
   description  : 1–3 sentences about the piece
   fabric       : e.g. "100% linen"
   care         : e.g. "Hand wash cold. Do not tumble dry. Warm iron."
   model        : how tall the model is and which size she is wearing,
                  e.g. height: "5'5\"", wearing: "XL"
   photos       : photos in the "images" folder. The FIRST photo is shown on
                  the shop page. Save your photos with these exact names
                  (or change the names here). Update "alt" to describe
                  what each photo really shows.
   measurements : GARMENT measurements in inches (the clothing, not the body)
                  for each size. You can rename the column names (e.g.
                  "Bust", "Length") — they become the table headings.
   ----------------------------------------------------------------- */
const PRODUCTS = [

  {
    id: "shirt-dress",
    name: "The Shirt Dress",
    category: "Dresses",
    colour: "Ivory stripe",
    price: "",
    sizes: ["L", "XL", "2XL", "3XL", "4XL"],
    isNew: true,
    description: "",
    fabric: "",
    care: "",
    model: { height: "", wearing: "" },
    photos: [
      { src: "images/shirt-dress-front.jpg",  alt: "The Shirt Dress in ivory stripe, front view" },
      { src: "images/shirt-dress-back.jpg",   alt: "The Shirt Dress in ivory stripe, back view" },
      { src: "images/shirt-dress-detail.jpg", alt: "Close-up of the ivory stripe fabric on The Shirt Dress" }
    ],
    measurements: {
      "L":   { "Bust": "", "Waist": "", "Hip": "", "Length": "" },
      "XL":  { "Bust": "", "Waist": "", "Hip": "", "Length": "" },
      "2XL": { "Bust": "", "Waist": "", "Hip": "", "Length": "" },
      "3XL": { "Bust": "", "Waist": "", "Hip": "", "Length": "" },
      "4XL": { "Bust": "", "Waist": "", "Hip": "", "Length": "" }
    }
  },

  {
    id: "statement-dress",
    name: "The Statement Dress",
    category: "Dresses",
    colour: "Black",
    price: "",
    sizes: ["L", "XL", "2XL", "3XL", "4XL"],
    isNew: true,
    description: "",
    fabric: "",
    care: "",
    model: { height: "", wearing: "" },
    photos: [
      { src: "images/statement-dress-front.jpg",  alt: "The Statement Dress in black, front view" },
      { src: "images/statement-dress-back.jpg",   alt: "The Statement Dress in black, back view" },
      { src: "images/statement-dress-detail.jpg", alt: "Close-up of the fabric on The Statement Dress in black" }
    ],
    measurements: {
      "L":   { "Bust": "", "Waist": "", "Hip": "", "Length": "" },
      "XL":  { "Bust": "", "Waist": "", "Hip": "", "Length": "" },
      "2XL": { "Bust": "", "Waist": "", "Hip": "", "Length": "" },
      "3XL": { "Bust": "", "Waist": "", "Hip": "", "Length": "" },
      "4XL": { "Bust": "", "Waist": "", "Hip": "", "Length": "" }
    }
  },

  {
    id: "tailored-shirt",
    name: "The Tailored Shirt",
    category: "Shirts",
    colour: "Olive",
    price: "",
    sizes: ["L", "XL", "2XL", "3XL", "4XL"],
    isNew: false,
    description: "",
    fabric: "",
    care: "",
    model: { height: "", wearing: "" },
    photos: [
      { src: "images/tailored-shirt-front.jpg",  alt: "The Tailored Shirt in olive, front view" },
      { src: "images/tailored-shirt-back.jpg",   alt: "The Tailored Shirt in olive, back view" },
      { src: "images/tailored-shirt-detail.jpg", alt: "Close-up of the collar and buttons on The Tailored Shirt in olive" }
    ],
    measurements: {
      "L":   { "Chest": "", "Shoulder": "", "Sleeve": "", "Length": "" },
      "XL":  { "Chest": "", "Shoulder": "", "Sleeve": "", "Length": "" },
      "2XL": { "Chest": "", "Shoulder": "", "Sleeve": "", "Length": "" },
      "3XL": { "Chest": "", "Shoulder": "", "Sleeve": "", "Length": "" },
      "4XL": { "Chest": "", "Shoulder": "", "Sleeve": "", "Length": "" }
    }
  },

  {
    id: "everyday-top",
    name: "The Everyday Top",
    category: "Tops",
    colour: "Ivory",
    price: "",
    sizes: ["L", "XL", "2XL", "3XL", "4XL"],
    isNew: false,
    description: "",
    fabric: "",
    care: "",
    model: { height: "", wearing: "" },
    photos: [
      { src: "images/everyday-top-front.jpg",  alt: "The Everyday Top in ivory, front view" },
      { src: "images/everyday-top-back.jpg",   alt: "The Everyday Top in ivory, back view" },
      { src: "images/everyday-top-detail.jpg", alt: "Close-up of the fabric on The Everyday Top in ivory" }
    ],
    measurements: {
      "L":   { "Bust": "", "Shoulder": "", "Length": "" },
      "XL":  { "Bust": "", "Shoulder": "", "Length": "" },
      "2XL": { "Bust": "", "Shoulder": "", "Length": "" },
      "3XL": { "Bust": "", "Shoulder": "", "Length": "" },
      "4XL": { "Bust": "", "Shoulder": "", "Length": "" }
    }
  },

  {
    id: "linen-co-ord",
    name: "The Linen Co-ord",
    category: "Co-ords",
    colour: "Chocolate",
    price: "",
    sizes: ["L", "XL", "2XL", "3XL", "4XL"],
    isNew: true,
    description: "",
    fabric: "",
    care: "",
    model: { height: "", wearing: "" },
    photos: [
      { src: "images/linen-co-ord-front.jpg",  alt: "The Linen Co-ord set in chocolate, front view" },
      { src: "images/linen-co-ord-back.jpg",   alt: "The Linen Co-ord set in chocolate, back view" },
      { src: "images/linen-co-ord-detail.jpg", alt: "Close-up of the linen texture on The Linen Co-ord in chocolate" }
    ],
    measurements: {
      "L":   { "Top bust": "", "Top length": "", "Bottom waist": "", "Bottom length": "" },
      "XL":  { "Top bust": "", "Top length": "", "Bottom waist": "", "Bottom length": "" },
      "2XL": { "Top bust": "", "Top length": "", "Bottom waist": "", "Bottom length": "" },
      "3XL": { "Top bust": "", "Top length": "", "Bottom waist": "", "Bottom length": "" },
      "4XL": { "Top bust": "", "Top length": "", "Bottom waist": "", "Bottom length": "" }
    }
  },

  {
    id: "wrap-midi",
    name: "The Wrap Midi",
    category: "Dresses",
    colour: "Olive",
    price: "",
    sizes: ["L", "XL", "2XL", "3XL", "4XL"],
    isNew: false,
    description: "",
    fabric: "",
    care: "",
    model: { height: "", wearing: "" },
    photos: [
      { src: "images/wrap-midi-front.jpg",  alt: "The Wrap Midi dress in olive, front view" },
      { src: "images/wrap-midi-back.jpg",   alt: "The Wrap Midi dress in olive, back view" },
      { src: "images/wrap-midi-detail.jpg", alt: "Close-up of the wrap tie on The Wrap Midi in olive" }
    ],
    measurements: {
      "L":   { "Bust": "", "Waist": "", "Hip": "", "Length": "" },
      "XL":  { "Bust": "", "Waist": "", "Hip": "", "Length": "" },
      "2XL": { "Bust": "", "Waist": "", "Hip": "", "Length": "" },
      "3XL": { "Bust": "", "Waist": "", "Hip": "", "Length": "" },
      "4XL": { "Bust": "", "Waist": "", "Hip": "", "Length": "" }
    }
  }

];


/* ---------- SIZE GUIDE (home page) ----------
   BODY measurements in inches for each size.
   Replace each "—" with a number, e.g. bust: "42–44"
   ----------------------------------------------------------------- */
const SIZE_GUIDE = [
  { size: "L",   bust: "—", waist: "—", hip: "—" },
  { size: "XL",  bust: "—", waist: "—", hip: "—" },
  { size: "2XL", bust: "—", waist: "—", hip: "—" },
  { size: "3XL", bust: "—", waist: "—", hip: "—" },
  { size: "4XL", bust: "—", waist: "—", hip: "—" }
];
