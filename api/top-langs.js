// GET /api/top-langs -> the "Most used languages" card: language shares by
// code size across owned, non-fork repositories, private ones included.

import { languagesData } from "./_lib/github.js";
import { languagesSvg } from "./_lib/svg.js";
import { serveCard } from "./_lib/respond.js";

export default serveCard("Most used languages", languagesData, languagesSvg);
