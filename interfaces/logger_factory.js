import Logger from "../impls/common/logging/Logger.js";
import {RUN_PARAMETERS} from "../config.sample.js";

export function createLogger(context) {
    return new Logger(context, RUN_PARAMETERS.logLevel);
}
