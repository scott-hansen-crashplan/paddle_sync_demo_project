import util from 'util';
import exec from 'node:child_process';
import {createLogger} from "../../../interfaces/logger_factory.js";
import {doesFileExist, loadFromDataFileAndParse, writeResultsToFile} from "../../common/helpers.js";
import path from 'path';
import { fileURLToPath } from 'url';
import prettyMs from "pretty-ms";
import fs from "fs";
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const log = createLogger('ClsDatabase');

class NamelessServiceDatabase {
    static resultsValidityChunkSize = 20 * 1000 * 60;
    static tempQueryFilePrefix = 'temp_query_';
    static tempResultFilePrefix = 'temp_result_';

    static async dynamicQueryFromFile(queryFilename, substitutionKey, substitutionValue) {
        // Load contents of the dynamic query template
        const staticQueryLocation = this.#resolveDynamicQueryLocation(queryFilename);
        if (!doesFileExist(staticQueryLocation)) {
            log.error(`Could not find static file for dynamic query at '${staticQueryLocation}' to use for substitution '${substitutionKey}'.`);
            return null;
        }
        let staticQueryContent;
        try {
            staticQueryContent = fs.readFileSync(staticQueryLocation, 'utf8').toString();
        } catch (err) {
            log.error(`Could not read query file at '${staticQueryLocation}'.`);
            return null;
        }

        // Replace contents to produce actual query file to be used (temporary)
        const tempQueryContent = staticQueryContent.replace(new RegExp(`\\$${substitutionKey}`, 's'), substitutionValue);
        const tempQueryLocation = this.#getTempQueryFilename(queryFilename, substitutionValue.slice(0, 10));
        try {
            fs.writeFileSync(tempQueryLocation, tempQueryContent);
        } catch (err) {
            log.error(`Could not write temporary query file at '${tempQueryLocation}'.`);
        }
        if (!doesFileExist(tempQueryLocation)) {
            log.error(`Temporary query file at '${tempQueryLocation}' was allegedly created without issue but it's not there.  Complain to Node fs, I'm bailing.`);
            return null;
        }

        // Run resolved query and delete afterwards
        const queryResults = await this.queryFromFile(path.basename(tempQueryLocation));
        if (!queryResults) {
            log.error(`Query from '${queryFilename}' failed, see logs above for details.`);
        }

        fs.unlinkSync(tempQueryLocation);
        return queryResults;
    }

    static async queryFromFile(queryFilename, resultFilename) {
        log.debug(`Performing SQL query from file '${queryFilename}'...`);
        const queryFullPath = this.#resolveStaticQueryLocation(queryFilename);
        if (!doesFileExist(queryFullPath)) {
            log.error(`Could not find query file at '${queryFullPath}'.`);
            return null;
        }
        log.debug(`'${queryFilename}' query loaded successfully.`);

        const intermediaryFilename = resultFilename ? this.#translateToPathInQueriesDir(resultFilename) : this.#getTempResultFilename(queryFilename);

        // Say the results are good for the remainder of the current 20-minute chunk since Unix epoch
        let checkValueNotRounded = (new Date().getTime() / this.resultsValidityChunkSize);
        let checkValue = Math.floor(checkValueNotRounded);
        if (resultFilename) {
            log.info(`Checking for existing recent results from '${queryFilename}' query in '${intermediaryFilename}'...`);
            const recentResultsMaybe = loadFromDataFileAndParse(intermediaryFilename, checkValue);
            if (recentResultsMaybe) {
                log.info(`Found recent results for prompt from '${queryFilename}' query in '${intermediaryFilename}', returning them instead of running the query again.`);
                return recentResultsMaybe;
            }
        }

        const rdsCommand = `some-rds-connecting-tool -w something -s something -V -e something -f ${queryFullPath} -o ${intermediaryFilename}`;

        const execPromisified = util.promisify(exec.exec);
        log.debug(`Full command: ${rdsCommand}`);
        log.debug(`Executing query on Staging Nameless Service database using \`some-rds-connecting-tool\`, make sure you have recently generated a token!`);
        const startTime = new Date();
        try {
            await execPromisified(rdsCommand);
        } catch (err) {
            // It seems to throw errors even when it actually works (ie data shows up in the expected location)
            log.debug(`Command to perform the SQL query via some-rds-connecting-tool failed with error:\n${err.message}, but it may have still worked.  We'll find out soon.`);
        }

        if (!doesFileExist(intermediaryFilename)) {
            log.warn(`Result file from some-rds-connecting-tool query was not found at '${intermediaryFilename}', can't continue.  Did you remember to generate a token first?  See https://(documentation)`);
            return null;
        }
        log.debug(`Query from '${queryFilename}' completed in ${prettyMs(new Date() - startTime)}.`);
        log.debug(`Result file from some-rds-connecting-tool query found as expected at '${intermediaryFilename}'.`);

        let resultFileContents = loadFromDataFileAndParse(intermediaryFilename);
        if (!resultFileContents || ((typeof resultFileContents !== 'object') && resultFileContents.length === 0)) {
            log.error(`Unable to load result file from '${intermediaryFilename}', but it does exist.  This is unexpected.`);
            return null;
        }

        if (resultFilename) {
            log.info(`Saving results from '${queryFilename}' query to '${intermediaryFilename}' for future use; they will be considered valid for the next ${prettyMs((checkValueNotRounded - checkValue) * this.resultsValidityChunkSize)}.`);
            writeResultsToFile(intermediaryFilename, resultFileContents, checkValue)
        } else {
            fs.unlinkSync(intermediaryFilename);
        }

        log.debug(`Successfully loaded and executed query from file '${queryFilename}' and saved results to '${intermediaryFilename}'.`);
        return resultFileContents;
    }

    // *** Private helpers *** //

    static #resolveStaticQueryLocation(queryFilename) {
        return this.#translateToPathInQueriesDir(queryFilename);
    }

    static #resolveDynamicQueryLocation(queryFilename) {
        return this.#translateToPathInQueriesDir(queryFilename,'dynamic');
    }

    static #getTempResultFilename(queryFilename) {
        if (queryFilename.startsWith(this.tempQueryFilePrefix)) {
            queryFilename = queryFilename.replace(this.tempQueryFilePrefix, '');
        }
        return this.#translateToPathInQueriesDir(`${this.tempResultFilePrefix}${queryFilename.replace('.sql', '.csv')}`);
    }

    static #getTempQueryFilename(filename, uniqueValue) {
        return this.#translateToPathInQueriesDir(`temp_query_${uniqueValue}_${filename}`);
    }

    static #translateToPathInQueriesDir(filename, subDir) {
        return __dirname + '/queries' + (subDir ? (`/${subDir}/`) : '/') + filename;
    }
}

export default NamelessServiceDatabase;