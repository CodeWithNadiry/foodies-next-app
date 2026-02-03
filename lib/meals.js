const { S3Client, PutObjectCommand } = require("@aws-sdk/client-s3");
const sql = require("better-sqlite3");
const slugify = require("slugify");
const xss = require("xss");
const path = require("path");

/* ---------------- DATABASE ---------------- */

// ✅ absolute path (VERY important for Next.js)
const dbPath = path.join(process.cwd(), "data", "meals.db");
const db = sql(dbPath);

/* ---------------- AWS S3 ---------------- */

const s3 = new S3Client({
  region: "us-east-1",
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
  },
});

/* ---------------- READ ---------------- */

async function getMeals() {
  // artificial delay (remove in production)
  await new Promise((resolve) => setTimeout(resolve, 5000));
  return db.prepare("SELECT * FROM meals").all();
}

function getMeal(slug) {
  return db.prepare("SELECT * FROM meals WHERE slug = ?").get(slug);
}

/* ---------------- WRITE ---------------- */

async function saveMeal(meal) {
  try {
    // 1. Create safe unique slug
    meal.slug = `${slugify(meal.title, { lower: true })}-${Date.now()}`;

    // 2. Sanitize instructions
    meal.instructions = xss(meal.instructions);

    // 3. Validate image type
    const allowedTypes = ["image/png", "image/jpeg", "image/webp"];
    if (!allowedTypes.includes(meal.image.type)) {
      throw new Error("Invalid image type");
    }

    // 4. Prepare file name
    const extension = meal.image.name.split(".").pop();
    const fileName = `${meal.slug}.${extension}`;

    // 5. Convert image to buffer
    const bufferedImage = Buffer.from(await meal.image.arrayBuffer());

    // 6. Upload to S3
    await s3.send(
      new PutObjectCommand({
        Bucket: "maxschwarzmueller-nextjs-demo-users-image",
        Key: fileName,
        Body: bufferedImage,
        ContentType: meal.image.type,
        ACL: "public-read", // ⭐ THIS IS THE FIX
      }),
    );

    // 7. Store image file name
    meal.image = fileName;

    // 8. Save to database
    db.prepare(
      `
      INSERT INTO meals
        (title, summary, instructions, creator, creator_email, image, slug)
      VALUES (
        @title,
        @summary,
        @instructions,
        @creator,
        @creator_email,
        @image,
        @slug
      )
    `,
    ).run(meal);
  } catch (error) {
    console.error("Saving meal failed:", error);
    throw new Error("Could not save meal");
  }
}

/* ---------------- EXPORTS ---------------- */

module.exports = {
  getMeals,
  getMeal,
  saveMeal,
};
