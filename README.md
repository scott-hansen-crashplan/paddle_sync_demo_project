# Demo Project for Syncing Downstream Services With Paddle

The code contained here is similar but not identical to a project I created & worked on around late 2025/early 2026.  It is intended purely as
an example of something I created for the purposes of solving a software engineering problem.  All product-specific details (including variable
names, comments, logging verbiage and database query elements such as column and table names, etc) have been redacted or replaced with generic
terms such that the general intent is preserved to some degree but no proprietary information or intellectual property remains, aside from some
publicly-documented concepts from the 3rd party payment processor Paddle.

## Context

At the time this was written, a testing ("staging") environment existed for an enterprise SaaS product ecosystem that involved several distinct
services (referred to variously as "nameless service", "other nameless service", etc) interacting with an external Paddle sandbox account.  Paddle is a
Merchant of Record SaaS product that provides payment processing, subscription management and related services for other SaaS products.  Each
such service maintained its own database and, as testing environments, were subject to deployment of code that had not been completely tested.
As such, the possibility existed for bugs to occur and for those databases to become out of sync.  Since there was no top-level enforcement
mechanism to maintain database coherency and agreement, such a situation did develop, and I was asked to perform a "cleanup" operation to resolve
the disconnects and get the environment back into a coherent state suitable for reliable testing of product code.  Since there were a large (but unknown)
number of entities (subscriptions, customers, etc) that had potentially gotten into an un-synced state, manual reconciliation was not feasible.  Additionally,
since there were multiple systems involved (to which we had varying levels of direct control over), and resolution would likely require operations
outside the standard flow-of-control, integrating a solution directly into a particular product's code was not desired.  Due to these circumstances, I decided
the best solution would be to create a separate, script-driven tool with well-defined interfaces for the systems involved that could perform the needed
operations in a reasonable amount of time, and with a predictable outcome that could be submitted to the QA team (in the form of a list of entities that
would be canceled or deleted).  The QA team would possess final veto power before running the tool to ensure nothing of critical importance in the test
environment would be lost as a result.

## Notes from the Developer

The code herein is **not** intended to be any of the following:
- An exhibition of my peak coding ability
- A maximally optimized solution
- Production-ready code

It is for demonstration purposes only and may not work in its current sanitized form, although I did use it several times in its original form, during which
it performed as expected and achieved the desired outcome.

## Why JavaScript?
As with many projects, this started as a use-case-specific tool created to meet an immediate need as quickly as possible, and thus reusability/extendability
were not built in from the start.  I chose to implement it as a Node (JavaScript) project for a few reasons:
- I knew making REST API calls would be a significant part of the ultimate solution, and performing such requests along with handling JSON responses is an
  innate part of JavaScript.
- As an interpreted, dynamic, weakly-typed language, it allowed for rapid iteration and experimentation without having to worry too much about strict type 
  checking or proper structure.
- Common downsides to JavaScript such as performance and resource consumption would not be significant concerns since it would be executed as a "run it
  once and done" paradigm.
- With Node, I would have access to a mature, trusted suite of libraries for performing non-web-related things like filesystem access and local process
  execution.

Having said that...it was not long before I wound up wishing I had actually chosen a language with a strong typing system like Java or Kotlin.  There were
a number of instances in which I ran into unexpected behavior caused by the lack of strict type checking.

## Technical Debt/Future Changes

As stated above, this was initially created as a quick way to achieve a goal and was unlikely to be reused much if ever.  For that reason, I did not spend a
lot of time thoughtfully planning out a coherent structure or well-structured, object-oriented design.  It started as just a single-file script with top-
level functions and no classes.  As I progressed, I quickly discovered that a lot of the things I was creating would need to be more reusable and extensible.
When the next "cleanup" ticket came in, I decided that any effort expended towards making
it more flexible would likely wind up saving time in the long run.  While developing the functionality needed to meet the new cleanup need, I began simultaneously
integrating changes to make it more object-oriented and extensible.  This included bundling together disparate top-level functions into classes representing
the systems at play (still all static methods at that point) and consolidating many hardcoded values into a config file, among other changes.  I also
fleshed out the console logging that I had included into something resembling an actual logging framework (at least the front end).  This is still not what I
would consider a finished product (inasmuch as such a thing exists in software engineering) and there are a number of things I would like to refine, improve
and add.  The main todos I will call out now are:
- Further refine existing classes to be more object-oriented.
  - Foremost, depend less on static methods in favor of instance methods.
  - Introduce inheritance and/or interfaces where appropriate, for example:
    - Interfaces for the method by which a system can be interacted with (API, CSV, SQL, etc).
    - Parent class (abstract if possible) for all systems with databases, with concrete classes for the specific services.
- Add unit tests to reduce reliance on "dry run" mode for testing.
- Switch to proper libraries for common things logging and CSV parsing that I implemented myself.