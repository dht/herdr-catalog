// Stable entry point through Herdr's clay-data link, independent of the checkout location.
import { main } from '../../../scripts/inbox.mjs'
if (process.argv[2]?.startsWith("native-")) await import("./native.mjs")
else await main()
