const express = require('express');
const router = express.Router();
const auditController = require('../controllers/auditController');

router.post('/start', auditController.startAudit);
router.get('/report/:id', auditController.getReport);

module.exports = router;
