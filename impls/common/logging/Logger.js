class Logger {
    static maxContextLength = 20;
    static logLevels = ['TRACE', 'DEBUG', 'INFO', 'WARN', 'ERROR'].reduce((map, level, inc, wholeArray) => {
        let longestLength = 0;
        // It's inefficient to do this in each iteration of the reduce lambda, but I don't know of a way to avoid it in
        // this static initialization (and it's a pretty light one-time lift)
        for (let levelString of wholeArray) {
            if (levelString.length > longestLength) {
                longestLength = levelString.length;
            }
        }
        map[level] = { id: inc, name: level, method: level === 'ERROR' ? console.error : console.log, padding: ' '.repeat(longestLength - level.length) };
        return map;
    }, {});

    constructor(context, logLevel) {
        let contextToUse;
        if (context.length > Logger.maxContextLength) {
            contextToUse = context.slice(0, (Logger.maxContextLength - 2)) + '🪓'; // I don't like emoji in logs but 1.) this is an internal tool and 2.) it uses up less of the allotted length than '...'
        } else {
            contextToUse = context;
        }
        this.context = contextToUse;
        this.contextPadding = ' '.repeat(Logger.maxContextLength - contextToUse.length);

        this.currentLogLevel = Logger.logLevels[logLevel] || Logger.logLevels.INFO;
    }

    // TIL you can make a Javascript method private with a '#'
    #log(level, message) {
        if (level.id >= this.currentLogLevel.id) {
            const timestamp = new Date().toISOString();
            const padding = level.padding;
            level.method(`[${timestamp}] | ${this.contextPadding}[${this.context}] | ${padding}${level.name} | ${message}`);
        }
    }

    trace(message) {
        this.#log(Logger.logLevels.TRACE, message);
    }

    debug(message) {
        this.#log(Logger.logLevels.DEBUG, message);
    }

    info(message) {
        this.#log(Logger.logLevels.INFO, message);
    }

    warn(message) {
        this.#log(Logger.logLevels.WARN, message);
    }

    error(message) {
        this.#log(Logger.logLevels.ERROR, message);
    }

    isAtLeastLogLevel(levelAsString) {
        if (!Object.keys(Logger.logLevels).includes(levelAsString)) {
            this.warn(`'${levelAsString}' ain't a log level. Valid log levels are: ${Object.keys(Logger.logLevels).join(', ')}`);
            return false;
        }
        return this.currentLogLevel.id <= Logger.logLevels[levelAsString].id;
    }
}

export default Logger;
