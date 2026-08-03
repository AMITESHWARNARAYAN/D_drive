import { Pool } from "pg";
import { config } from "../config.js";

export const pool = new Pool({ connectionString: config.databaseUrl });

pool.on("error", (error) => {
  console.error("Unexpected PostgreSQL pool error", error);
});
