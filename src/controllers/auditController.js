const AuditService = require('../services/auditService');

class AuditController {
    async startAudit(req, res) {
        try {
            const { url, depth = 1, useOwnKeys = false, apiKeys = {} } = req.body;
            
            if (!url) {
                return res.status(400).json({ error: 'URL is required' });
            }

            const auditService = new AuditService(useOwnKeys ? apiKeys : null);
            const auditId = Date.now().toString();
            
            // Start audit in background
            auditService.performAudit(url, depth, auditId)
                .catch(err => console.error('Audit error:', err));

            res.json({ 
                success: true, 
                auditId,
                message: 'Audit started. This may take a few minutes...'
            });

        } catch (error) {
            console.error('Start audit error:', error);
            res.status(500).json({ error: error.message });
        }
    }

    async getReport(req, res) {
        try {
            const { id } = req.params;
            const report = await AuditService.getReport(id);
            
            if (!report) {
                return res.status(404).json({ error: 'Report not found' });
            }

            res.json(report);
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    }
}

module.exports = new AuditController();
