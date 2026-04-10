import {loadFromDataFileAndParse} from "../common/helpers.js";
import {createLogger} from "../../interfaces/logger_factory.js";

const log = createLogger('NamelessPs')

export function getSomethingFromCsv(filename) {
    // Right now we're just getting them from a CSV file dumped in a ticket.  Download it and put it in here if you haven't.
    log.info(`Getting some data from ${filename}...`);
    let loadedData = loadFromDataFileAndParse(filename);
    if (!loadedData) {
        return null;
    }
    return new Set(loadedData.map(data => data.relevantField));
}
