'use strict';
require('./scripts/init-database')
    .initializeDatabase()
    .catch((error) => {
        console.error(error.message);
        process.exitCode = 1;
    });
