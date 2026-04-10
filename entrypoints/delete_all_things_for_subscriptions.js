// [Jira ticket #]
// Deletes all [things] associated with canceled subscriptions (based on existing list)

import {createLogger} from "../interfaces/logger_factory.js";
import NamelessServer from "../interfaces/nameless_server.js";
import {
    appendResultsToFile,
    thingDeletionLoop,
    thingRetryLoop, isDryRun,
    loadFromDataFileAndParse
} from "../impls/common/helpers.js";
import {PERSISTENCE_FILE_NAMES, RUN_PARAMETERS} from "../config.sample.js";
import prettyMs from "pretty-ms";

const startTime = new Date();

const log = createLogger('DeleteSubThings');

const subListFile = PERSISTENCE_FILE_NAMES.otherFile2;
log.info(`Beginning task of deleting all [things] pertaining to subscriptions in '${subListFile}'...`);

let subList = loadFromDataFileAndParse(subListFile);

// Make sure list is of just subId strings, not objects (which is what is output by dry run mode)
if (subList.length > 0 && typeof subList[0] !== "string") {
    subList = subList.map((sub) => sub.subscription_id);
}

if (!subList) {
    log.error(`Could not load list of canceled subscriptions from '${subListFile}'.  See logs above.`);
    process.exit(1);
}
log.info(`Loaded ${subList.length} canceled subscriptions from '${subListFile}'.`);

if (isDryRun()) {
    log.info(`Dry run mode enabled, will not actually delete any [things].`);
} else {
    log.info(`Running in DANGER mode, will delete all [things] for canceled subscriptions listed in ${subListFile}.  Abort now if you didn't mean to do this.`);
}

const alreadyCleanedFile = PERSISTENCE_FILE_NAMES.otherFile3;
log.debug(`Checking for previously cleaned up subscriptions in '${alreadyCleanedFile}'...`);
const alreadyCleanedList = loadFromDataFileAndParse(alreadyCleanedFile);
if (alreadyCleanedList && (alreadyCleanedList.length > 0)) {
    const filterSet = new Set(alreadyCleanedList);
    const initialSize = subList.length;
    log.info(`Filtering out subscriptions that were already cleaned up from the list of ${alreadyCleanedList.size} subscriptions to delete [things] for...`)
    subList = subList.filter(subId => !filterSet.has(subId));
    log.info(`Filtered out ${initialSize - subList.length} subscriptions, ${subList.length} subscriptions remain to clean up.`);
} else {
    log.info(`No list of previously-deleted subscriptions were found.  If this is the first time running or you intentionally deleted it, this is normal.  If not, consider aborting and investigating.`);
}

// On dry run, overwrite any existing deleted [things] list file on the first iteration, then build on it for the
// remainder of the current execution (it's set to false at the end of the loop).  Note that dry run and actual runs use
// different names for the results file, so there's no impact on the results file from one mode on the other.
let doOverwriteResultsFile = isDryRun();
let totalThingsDeleted = 0;
let totalSubscriptionsCleaned = 0;
let progress = 0;
const progressUpdateInterval = 5;
const roundDurations = [];

log.info(`Entering main execution loop with ${subList.length} subscriptions to delete [things] for.  This may take a while, progress will be logged every ${progressUpdateInterval} subscriptions processed...`);

for (const subId of subList) {
    const roundStartTimestamp = new Date();
    progress++;
    const subThings = await NamelessServer.getAllThingsForThingParentId(subId)

    if (progress % progressUpdateInterval === 0) {
        const averageRoundDuration = roundDurations.reduce((a, b) => a + b) / roundDurations.length;
        log.info(`Progress update: ${progress}/${subList.length} subscriptions processed, ${totalThingsDeleted} total [things] deleted so far.  Total elapsed time: ${prettyMs(Date.now() - startTime)}, estimated time remaining: ${prettyMs((subList.length - progress) * averageRoundDuration)}.`);
    }

    if (!subThings) {
        log.warn(`Could not get [things] for subscriptionId=${subId}.  Continuing to next one.`);
        roundDurations.push(new Date() - roundStartTimestamp);
        continue;
    }
    if (subThings.length === 0) {
        log.info(`No [things] found for subscriptionId=${subId}.  Continuing to next one.`);
        roundDurations.push(new Date() - roundStartTimestamp);
        continue;
    }
    log.debug(`Found ${subThings.length} [things] for subscriptionId=${subId}.`);

    // Round == subscriptionId here
    const numThingsDeleted = await thingDeletionLoop(subThings, subId, doOverwriteResultsFile);
    totalThingsDeleted += numThingsDeleted;
    doOverwriteResultsFile = false;
    if (numThingsDeleted !== subThings.length) {
        log.warn(`Only deleted ${numThingsDeleted} of ${subThings.length} [things] for subscriptionId=${subId}, so something went wrong.  See logs for details.`);
    } else {
        log.debug(`Successfully deleted all ${subThings.length} [things] for subscriptionId=${subId}.`);
        appendResultsToFile(alreadyCleanedFile, [subId]);
        totalSubscriptionsCleaned++;
    }
    roundDurations.push(new Date() - roundStartTimestamp);
}

log.info(`Process completed after ${prettyMs(Date.now() - startTime)}, deleted ${totalThingsDeleted} [things] resulting in ${totalSubscriptionsCleaned} subscriptions being fully cleaned up (ie all related [things] deleted from [other thing]).`);
