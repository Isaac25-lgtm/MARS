/** @type {import('@dhis2/cli-app-scripts').D2Config} */
const config = {
    type: 'app',
    name: 'mars',
    title: 'MARS · Malaria surveillance',
    description:
        'MARS (Malaria Antimalarial Resistance Surveillance), Ministry of Health Uganda: malaria testing, patients who test positive again, patient journeys, treatment and stock, data quality, maps and exports, from eRegisters. Read-only; data follow each user\'s eRegisters permissions.',
    minDHIS2Version: '2.41',
    entryPoints: {
        app: './src/App.tsx',
    },
}

module.exports = config
