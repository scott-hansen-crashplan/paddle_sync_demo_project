import fs from "fs";
import {createLogger} from "../../interfaces/logger_factory.js";
import {PERSISTENCE_FILE_NAMES, RUN_PARAMETERS} from "../../config.sample.js";
import NamelessServer from "../../interfaces/nameless_server.js";

const log = createLogger('Helpers');

export function doesFileExist(filename) {
    if (!(typeof filename === 'string')) {
        log.warn(`${filename} isn't a string, you gotta pass a string.`)
        return false;
    }

    return fs.existsSync(filename);
}

export function loadFromDataFileAndParse(fileName, checkValue) {
    const resultsParsed = [];
    let result;
    try {
        result = fs.readFileSync(fileName, 'utf8').split("\n").filter(line => line.length > 0)
    } catch (err) {
        if (err.code === 'ENOENT') {
            // Log at debug, this may not be cause for concern
            log.debug(`File not found at '${fileName}', can't load any data.`);
        } else {
            log.warn(err);
        }
        return null
    }

    if ((result.length === 0) || !result.some(line => line.trim().length > 0)) {
        log.debug(`File at '${fileName}' is empty, can't load any data.`);
        return resultsParsed;
    }

    const firstLine = result[0];
    if (checkValue) {
        const maybeCheckValue = Number.parseInt(firstLine);
        if (maybeCheckValue && !isNaN(maybeCheckValue)) {
            log.debug(`Found checkValue of ${maybeCheckValue} in first line of persistence file at ${fileName}.`)
        } else {
            log.info(`Was looking for an integer as a check value for persistence file at ${fileName}, but found ${maybeCheckValue}, not loading saved data.`)
        }
        const definiteCheckValue = Number.parseInt(result.shift()); // Promoted!
        if (definiteCheckValue !== checkValue) {
            log.info(`Was looking for a checkValue of ${checkValue} for persistence file at ${fileName}, but found ${definiteCheckValue}, data is no longer valid.`)
            return null;
        } else {
            log.debug(`Found matching checkValue ${definiteCheckValue} in persistence file at ${fileName}, loading saved data.`)
        }
    }
    let parsedHeaders = null;
    if (result[0].includes(',')) {
        // It's a CSV (hopefully!), read in the next line as headers
        let rawHeaders = result.shift();
        parsedHeaders = rawHeaders.split(',');

        // The rest are just data/values
        let lineNumber = 0;
        for (let line of result) {
            lineNumber++;
            let parsedLine = {};
            // Hope that any column with inner commas is the last one
            const delimiter = line.startsWith('"') ? '",' : ',';
            let lineData = line.split(delimiter);
            let columnNumber = -1;
            while (true) {
                columnNumber++;
                if (!(parsedHeaders[columnNumber] || lineData[columnNumber])) {
                    break;
                }

                if (!parsedHeaders[columnNumber]) {
                    log.trace(`Bonus commas detected in CSV data of file '${fileName}' at line ${lineNumber}.  Packing excess values into the last column.`);
                    log.trace(`Irregular line data: ${lineData}`);
                    let lastLineData = '';
                    while (lineData[columnNumber]) {
                        lastLineData += delimiter + lineData[columnNumber];
                        columnNumber++;
                    }
                    parsedLine[parsedHeaders[columnNumber]] = lastLineData;
                    break;
                }

                if (!lineData[columnNumber]) {
                    log.trace(`Not enough values in CSV data of file '${fileName}' at line ${lineNumber}.  Using empty strings for remainder of column values.`);
                    log.trace(`Irregular line data: ${lineData}`);
                    while (parsedHeaders[columnNumber]) {
                        lineData[parsedHeaders[columnNumber]] = '';
                        columnNumber++;
                    }
                    break;
                }
                parsedLine[parsedHeaders[columnNumber]] = lineData[columnNumber];
            }
            resultsParsed.push(parsedLine);
        }
    } else {
        resultsParsed.push(...result);
    }
    return resultsParsed;
}

// Check value is any numeric value you want to use that, when we attempt to load the data later using the same variable's value,
// will indicate that it has become stale if the two are not equal.  Example: loading persisted subscriptions originating from Paddle.
// We know the subscriptions data has probably not changed if the estimatedTotal value taken from a GET /subscriptions is the same
// as it was the last time we checked (yeah maybe an equal number were canceled and added, but good enough).
export function writeResultsToFile(fileName, lines, checkValue) {
    let linesToWrite = [];
    if (checkValue) {
        linesToWrite.push(checkValue);
    }

    let isACsv = false;
    // Low-effort check to see if the data should be written as a CSV
    if (lines.length > 0 && (typeof lines[0] === 'object')) {
        linesToWrite.push(Object.keys(lines[1]).join(','));
        isACsv = true;
    }
    for (let line of lines) {
        if (isACsv) {
            let lineToWrite = Object.values(line).join(',')
            linesToWrite.push(lineToWrite);
        } else {
            linesToWrite.push(line);
        }
    }
    try {
        fs.writeFileSync(fileName, linesToWrite.join('\n') + '\n');
        return true;
    } catch (err) {
        log.warn(err);
        return false;
    }
}

export function appendResultsToFile(fileName, lines) {
    try {
        fs.appendFileSync(fileName, lines.join('\n') + '\n');
        return true;
    } catch (err) {
        log.warn(err)
        return false;
    }
}

export function isDryRun() {
    // Logic looks weird/extra, but it's to be sure we only return false (ie go ahead with something potentially dangerous) if it's explicitly set to false
    return (!(RUN_PARAMETERS.dryRun === false));
}

export async function thingDeletionLoop(things, roundNumber, doOverwrite) {
    const deletedThings = [];

    if (things.length === 0) {
        return 0;
    }
    // Flexibly accept either array of thingUid strings or [thing] objects with thing_uid field
    if (typeof things[0] !== 'object') {
        if (typeof things[0] !== 'string') {
            log.warn(`What the heck is this thing?  ${things[0]}`);
            return 0;
        }
        things = things.map(thingUid => ({thing_uid: thingUid, paddle_customer_id: 'unknown'}));
    }

    let progress = 0;
    for (const thing of things) {
        if (!(await NamelessServer.deleteThing(thing.thing_uid))) {
            log.warn(`Could not delete [thing] with uid=${thing.thing_uid}.  Stopping now out of caution.`);
            break;
        }
        if (++progress % 10 === 0) {
            log.info(`Periodic Progress Update: Deleted ${progress} [things] out of ${things.length}` + (roundNumber ? `in round ${roundNumber}.` : '.'));
        }
        deletedThings.push(`${thing.thing_uid},${thing.paddle_customer_id || thing.thing_customer_id}${thing.created ? ',' + thing.created : ''}`);
        log.debug(`Successfully deleted [thing] with uid=${thing.thing_uid}.`);
    }

    if (roundNumber) {
        log.debug(`Deleted ${deletedThings.length} [thing](s) in round ${roundNumber}.`);
        const roundBanner = banner(`[thing] Deletion Round ${roundNumber}, [things] Deleted = ${deletedThings.length}, ${new Date()}`);
        deletedThings.unshift(...roundBanner)
    } else {
        log.debug(`[thing] deletion complete for round ${roundNumber}, deleted ${deletedThings.length} [thing](s).`);
    }

    writeDeletedThingUidsToFile(deletedThings, doOverwrite ?? isDryRun());
    return (deletedThings.length - (roundNumber ? 3 : 0));
}

export async function thingRetryLoop(thingUids) {
    const retriedThings = [];
    let progress = 0;
    for (const thingUid of thingUids) {
        if (!(await NamelessServer.retryThing(thingUid))) {
            log.warn(`Could not retry [thing] with uid=${thingUid}.  Continuing to next one.`);
            continue;
        }
        if (++progress % 10 === 0) {
            log.info(`Periodic Progress Update: Retried ${progress} [things] out of ${thingUids.length}.`);
        }
        retriedThings.push(thingUid);
        log.debug(`Successfully retried [thing] with uid=${thingUid}.`);
    }

    if (!writeResultsToFile(PERSISTENCE_FILE_NAMES.otherFile1, retriedThings)) {
        log.warn(`Could not write list of retried [things] to ${PERSISTENCE_FILE_NAMES.otherFile1}.  Here they are for reference:\n\t${retriedThings.join("\n\t")}`)
    }
    return (retriedThings.length);
}

function banner(message) {
    const bannerMaxLength = 150;
    if (message.length > bannerMaxLength) {
        message = message.substring(0, bannerMaxLength - 1) + '🪓';
    }
    const bannerMessageRow = `*** ${message} ***`;
    const bannerStarPadding = '*'.repeat(bannerMessageRow.length);
    return [bannerStarPadding, bannerMessageRow, bannerStarPadding];
}

function writeDeletedThingUidsToFile(deletedThings, doOverwrite) {
    if (doOverwrite) {
        writeResultsToFile(PERSISTENCE_FILE_NAMES.resultsFile4, deletedThings);
    } else {
        if (!appendResultsToFile(PERSISTENCE_FILE_NAMES.resultsFile4, deletedThings)) {
            log.warn(`Could not write batch of deleted [things] to ${PERSISTENCE_FILE_NAMES.resultsFile4}.  Here they are for reference:\n\t${deletedThings.join("\n\t")}`)
        }
    }
}