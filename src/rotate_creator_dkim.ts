import { createInfrai } from "./infrai.js";
import { rotateCreatorDkim } from "./domain_handoff.js";

const apiKey = process.env.INFRAI_API_KEY;
const domain = process.env.SENDING_DOMAIN;
if (!apiKey || !domain) throw new Error("Set INFRAI_API_KEY and SENDING_DOMAIN before rotating DKIM");

const result = await rotateCreatorDkim(domain, createInfrai(apiKey));
console.log(JSON.stringify(result, null, 2));
