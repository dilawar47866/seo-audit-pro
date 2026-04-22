const axios = require('axios');
const cheerio = require('cheerio');
const { OpenAI } = require('openai');
const { ApifyClient } = require('apify-client');
const URL = require('url-parse');
const fs = require('fs').promises;
const path = require('path');

class AuditService {
    constructor(customKeys = null) {
        this.openai = new OpenAI({
            apiKey: customKeys?.openai || process.env.OPENAI_API_KEY
        });
        
        this.serperKey = customKeys?.serper || process.env.SERPER_API_KEY;
        this.apifyClient = new ApifyClient({
            token: customKeys?.apify || process.env.APIFY_API_KEY
        });
    }

    async performAudit(url, depth, auditId) {
        const report = {
            id: auditId,
            url,
            status: 'running',
            startTime: new Date(),
            results: {}
        };

        try {
            console.log('🕷️  Crawling website...');
            const crawlData = await this.crawlWebsite(url, depth);
            report.results.crawl = crawlData;

            console.log('🔧 Analyzing technical SEO...');
            const technicalSEO = await this.analyzeTechnicalSEO(url, crawlData);
            report.results.technical = technicalSEO;

            console.log('📄 Analyzing on-page SEO...');
            const onPageSEO = await this.analyzeOnPageSEO(crawlData.pages);
            report.results.onPage = onPageSEO;

            console.log('🤖 AI Content Analysis...');
            const contentAnalysis = await this.analyzeContentWithAI(crawlData.pages);
            report.results.content = contentAnalysis;

            console.log('🔍 AI Deep Page Analysis...');
            const deepAnalysis = await this.aiDeepPageAnalysis(onPageSEO, technicalSEO);
            report.results.aiDeepAnalysis = deepAnalysis;

            console.log('🔗 Analyzing backlinks...');
            const backlinks = await this.analyzeBacklinks(url);
            report.results.backlinks = backlinks;

            console.log('📊 Competitor analysis...');
            const competitors = await this.analyzeCompetitors(url);
            report.results.competitors = competitors;

            console.log('⚡ Performance analysis...');
            const performance = await this.analyzePerformance(url);
            report.results.performance = performance;

            console.log('💡 Generating AI recommendations...');
            const recommendations = await this.generateEnhancedRecommendations(report.results);
            report.results.recommendations = recommendations;

            report.status = 'completed';
            report.endTime = new Date();
            report.score = this.calculateOverallScore(report.results);

            await this.saveReport(auditId, report);
            
            console.log('✅ Audit completed!');
            return report;

        } catch (error) {
            console.error('Audit error:', error);
            report.status = 'failed';
            report.error = error.message;
            await this.saveReport(auditId, report);
            throw error;
        }
    }

    shouldSkipUrl(url) {
        const skipPatterns = [
            '/cdn-cgi/', '/wp-json/', '/feed/', '.xml', '.pdf', 
            '.jpg', '.png', '.gif', 'mailto:', 'tel:', 'javascript:', '#'
        ];
        return skipPatterns.some(pattern => url.includes(pattern));
    }

    async crawlWebsite(url, depth) {
        const visited = new Set();
        const pages = [];
        const baseUrl = new URL(url);
        const self = this;

        async function crawl(currentUrl, currentDepth) {
            if (currentDepth > depth || visited.has(currentUrl) || visited.size >= 50) return;
            if (self.shouldSkipUrl(currentUrl)) return;
            
            visited.add(currentUrl);

            try {
                const response = await axios.get(currentUrl, {
                    timeout: 10000,
                    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; SEO-Audit-Bot/1.0)' }
                });

                const $ = cheerio.load(response.data);
                
                const pageData = {
                    url: currentUrl,
                    statusCode: response.status,
                    title: $('title').text().trim(),
                    metaDescription: $('meta[name="description"]').attr('content') || '',
                    h1: $('h1').map((i, el) => $(el).text().trim()).get(),
                    h2: $('h2').map((i, el) => $(el).text().trim()).get(),
                    images: $('img').map((i, el) => ({
                        src: $(el).attr('src'),
                        alt: $(el).attr('alt') || ''
                    })).get(),
                    links: $('a').map((i, el) => $(el).attr('href')).get().filter(Boolean),
                    wordCount: $('body').text().split(/\s+/).filter(w => w.length > 0).length,
                    canonical: $('link[rel="canonical"]').attr('href') || '',
                    ogTags: {
                        title: $('meta[property="og:title"]').attr('content') || '',
                        description: $('meta[property="og:description"]').attr('content') || '',
                        image: $('meta[property="og:image"]').attr('content') || ''
                    },
                    schemaMarkup: $('script[type="application/ld+json"]').html() || ''
                };

                pages.push(pageData);

                if (currentDepth < depth && pages.length < 50) {
                    const internalLinks = pageData.links
                        .filter(link => {
                            if (!link || self.shouldSkipUrl(link)) return false;
                            if (link.startsWith('/')) return true;
                            try {
                                const linkUrl = new URL(link, currentUrl);
                                return linkUrl.hostname === baseUrl.hostname;
                            } catch {
                                return false;
                            }
                        })
                        .map(link => {
                            try {
                                return new URL(link, currentUrl).href;
                            } catch {
                                return null;
                            }
                        })
                        .filter(Boolean)
                        .slice(0, 5);

                    for (const link of internalLinks) {
                        await crawl(link, currentDepth + 1);
                    }
                }

            } catch (error) {
                if (!currentUrl.includes('/cdn-cgi/')) {
                    console.error(`Error crawling ${currentUrl}:`, error.message);
                }
            }
        }

        await crawl(url, 0);
        return { totalPages: pages.length, pages: pages };
    }

    async analyzeTechnicalSEO(url, crawlData) {
        const issues = [];
        const warnings = [];
        const pageSpecificIssues = [];

        try {
            const urlObj = new URL(url);
            
            const robotsUrl = `${urlObj.protocol}//${urlObj.host}/robots.txt`;
            try {
                await axios.get(robotsUrl, { timeout: 5000 });
                warnings.push({ type: 'info', message: '✓ robots.txt found' });
            } catch {
                issues.push({ type: 'warning', message: '⚠ robots.txt not found' });
            }

            const sitemapUrl = `${urlObj.protocol}//${urlObj.host}/sitemap.xml`;
            try {
                await axios.get(sitemapUrl, { timeout: 5000 });
                warnings.push({ type: 'info', message: '✓ sitemap.xml found' });
            } catch {
                issues.push({ type: 'warning', message: '⚠ sitemap.xml not found' });
            }

            if (!url.startsWith('https://')) {
                issues.push({ type: 'error', message: '✗ Site is not using HTTPS' });
            } else {
                warnings.push({ type: 'info', message: '✓ Site uses HTTPS' });
            }

            // Detailed duplicate title check
            const titleMap = new Map();
            crawlData.pages.forEach(page => {
                if (page.title) {
                    if (!titleMap.has(page.title)) {
                        titleMap.set(page.title, []);
                    }
                    titleMap.get(page.title).push(page.url);
                }
            });

            titleMap.forEach((urls, title) => {
                if (urls.length > 1) {
                    issues.push({ 
                        type: 'warning', 
                        message: `⚠ Duplicate title "${title}" found on:`,
                        pages: urls
                    });
                }
            });

            // Missing meta descriptions with page URLs
            const missingMetaPages = crawlData.pages.filter(p => !p.metaDescription);
            if (missingMetaPages.length > 0) {
                issues.push({ 
                    type: 'warning', 
                    message: `⚠ ${missingMetaPages.length} pages missing meta descriptions:`,
                    pages: missingMetaPages.map(p => p.url).slice(0, 5)
                });
            }

            // Images without alt text - specific pages
            crawlData.pages.forEach(page => {
                const missingAltImages = page.images.filter(img => !img.alt);
                if (missingAltImages.length > 0) {
                    pageSpecificIssues.push({
                        page: page.url,
                        issue: `${missingAltImages.length} images without alt text`,
                        images: missingAltImages.map(img => img.src).slice(0, 3)
                    });
                }
            });

            if (pageSpecificIssues.length > 0) {
                issues.push({
                    type: 'warning',
                    message: `⚠ Images without alt text detected:`,
                    pageDetails: pageSpecificIssues
                });
            }

        } catch (error) {
            console.error('Technical SEO analysis error:', error);
        }

        return { issues, warnings, score: this.calculateTechnicalScore(issues) };
    }

    async analyzeOnPageSEO(pages) {
        const analysis = [];

        pages.forEach(page => {
            const pageIssues = [];

            if (!page.title) {
                pageIssues.push('❌ Missing title tag');
            } else if (page.title.length < 30) {
                pageIssues.push(`⚠️ Title too short (${page.title.length} chars) - Recommended: 50-60 chars`);
            } else if (page.title.length > 60) {
                pageIssues.push(`⚠️ Title too long (${page.title.length} chars) - Current: "${page.title.substring(0, 60)}..."`);
            }

            if (!page.metaDescription) {
                pageIssues.push('❌ Missing meta description');
            } else if (page.metaDescription.length < 120) {
                pageIssues.push(`⚠️ Meta description too short (${page.metaDescription.length} chars)`);
            } else if (page.metaDescription.length > 160) {
                pageIssues.push(`⚠️ Meta description too long (${page.metaDescription.length} chars) - Current: "${page.metaDescription.substring(0, 80)}..."`);
            }

            if (page.h1.length === 0) {
                pageIssues.push('❌ Missing H1 tag');
            } else if (page.h1.length > 1) {
                pageIssues.push(`⚠️ Multiple H1 tags found (${page.h1.length}): ${page.h1.join(', ')}`);
            }

            if (page.wordCount < 300) {
                pageIssues.push(`⚠️ Low word count (${page.wordCount} words) - Recommended: 300+ words`);
            }

            if (!page.canonical) {
                pageIssues.push('⚠️ Missing canonical URL');
            }

            analysis.push({
                url: page.url,
                title: page.title,
                titleLength: page.title?.length || 0,
                metaDescLength: page.metaDescription?.length || 0,
                wordCount: page.wordCount,
                issues: pageIssues,
                score: this.calculatePageScore(pageIssues)
            });
        });

        return analysis.sort((a, b) => a.score - b.score); // Sort by score (lowest first)
    }

    async aiDeepPageAnalysis(onPageSEO, technicalSEO) {
        try {
            const problemPages = onPageSEO.filter(p => p.score < 80);
            
            if (problemPages.length === 0) {
                return { analysis: "All pages are well optimized! Great job!" };
            }

            const pagesSummary = problemPages.slice(0, 5).map(page => 
                `URL: ${page.url}\nScore: ${page.score}/100\nIssues:\n${page.issues.join('\n')}`
            ).join('\n\n---\n\n');

            const response = await this.openai.chat.completions.create({
                model: "gpt-3.5-turbo",
                messages: [{
                    role: "system",
                    content: "You are an SEO expert. Analyze these page issues and provide specific, actionable fixes for each page."
                }, {
                    role: "user",
                    content: `Analyze these pages with SEO issues and provide specific recommendations:\n\n${pagesSummary}`
                }],
                max_tokens: 500,
                temperature: 0.7
            });

            return {
                problemPagesCount: problemPages.length,
                analysis: response.choices[0].message.content,
                detailedPages: problemPages.slice(0, 5)
            };

        } catch (error) {
            console.error('AI deep analysis error:', error.message);
            return { error: 'AI analysis unavailable' };
        }
    }

    async analyzeContentWithAI(pages) {
        try {
            const samplePages = pages.slice(0, 3);
            const analyses = [];

            for (const page of samplePages) {
                const content = `
URL: ${page.url}
Title (${page.title?.length || 0} chars): ${page.title}
Meta Description (${page.metaDescription?.length || 0} chars): ${page.metaDescription}
H1: ${page.h1.join(', ')}
Word Count: ${page.wordCount}
                `.trim();

                const response = await this.openai.chat.completions.create({
                    model: "gpt-3.5-turbo",
                    messages: [{
                        role: "system",
                        content: "You are an SEO expert. Provide 3 specific, actionable recommendations for this page."
                    }, {
                        role: "user",
                        content: `Analyze this page:\n${content}`
                    }],
                    max_tokens: 200,
                    temperature: 0.7
                });

                analyses.push({
                    url: page.url,
                    recommendations: response.choices[0].message.content
                });
            }

            return analyses;

        } catch (error) {
            console.error('AI content analysis error:', error.message);
            return [{ error: 'AI analysis unavailable' }];
        }
    }

    async analyzeBacklinks(url) {
        try {
            const urlObj = new URL(url);
            const domain = urlObj.hostname;
            
            const response = await axios.post('https://google.serper.dev/search', {
                q: `link:${domain}`,
                num: 10
            }, {
                headers: {
                    'X-API-KEY': this.serperKey,
                    'Content-Type': 'application/json'
                },
                timeout: 10000
            });

            return {
                estimatedBacklinks: response.data.searchInformation?.totalResults || 'N/A',
                topBacklinks: (response.data.organic || []).slice(0, 5).map(r => ({
                    title: r.title,
                    url: r.link
                }))
            };

        } catch (error) {
            return { estimatedBacklinks: 'Error', topBacklinks: [] };
        }
    }

    async analyzeCompetitors(url) {
        try {
            const urlObj = new URL(url);
            const domain = urlObj.hostname.replace('www.', '');
            const keyword = domain.split('.')[0];

            const response = await axios.post('https://google.serper.dev/search', {
                q: keyword,
                num: 5
            }, {
                headers: {
                    'X-API-KEY': this.serperKey,
                    'Content-Type': 'application/json'
                },
                timeout: 10000
            });

            return {
                competitors: (response.data.organic || []).slice(0, 5).map(r => ({
                    title: r.title,
                    url: r.link,
                    snippet: r.snippet
                }))
            };

        } catch (error) {
            return { competitors: [] };
        }
    }

    async analyzePerformance(url) {
        try {
            const start = Date.now();
            await axios.get(url, { timeout: 30000 });
            const loadTime = Date.now() - start;

            let rating = 'Poor';
            if (loadTime < 1000) rating = 'Excellent';
            else if (loadTime < 2000) rating = 'Good';
            else if (loadTime < 3000) rating = 'Average';

            return { loadTime, rating };

        } catch (error) {
            return { loadTime: 0, rating: 'Error' };
        }
    }

    async generateEnhancedRecommendations(results) {
        try {
            const technicalIssues = results.technical?.issues?.length || 0;
            const problemPages = results.onPage?.filter(p => p.score < 80).length || 0;
            const avgScore = results.onPage?.length > 0 
                ? Math.round(results.onPage.reduce((acc, p) => acc + p.score, 0) / results.onPage.length)
                : 0;

            const summary = `
Technical Issues: ${technicalIssues}
Pages with Problems: ${problemPages}
Average Page Score: ${avgScore}/100
Load Time: ${results.performance?.loadTime || 0}ms
Total Pages: ${results.crawl?.totalPages || 0}

Top Page Issues:
${results.onPage?.slice(0, 3).map(p => `- ${p.url} (Score: ${p.score}): ${p.issues.join(', ')}`).join('\n')}
            `.trim();

            const response = await this.openai.chat.completions.create({
                model: "gpt-3.5-turbo",
                messages: [{
                    role: "system",
                    content: "You are an SEO expert. Provide 5 prioritized, specific, actionable recommendations with clear steps."
                }, {
                    role: "user",
                    content: `Based on this audit:\n\n${summary}\n\nProvide top 5 recommendations:`
                }],
                max_tokens: 400,
                temperature: 0.7
            });

            return response.choices[0].message.content.split('\n').filter(r => r.trim());

        } catch (error) {
            return [
                '1. Fix technical SEO issues',
                '2. Optimize page titles and meta descriptions',
                '3. Add alt text to all images',
                '4. Improve content quality and length',
                '5. Enhance site performance'
            ];
        }
    }

    calculateTechnicalScore(issues) {
        const errorCount = issues.filter(i => i.type === 'error').length;
        const warningCount = issues.filter(i => i.type === 'warning').length;
        return Math.max(0, 100 - (errorCount * 15) - (warningCount * 5));
    }

    calculatePageScore(issues) {
        return Math.max(0, 100 - (issues.length * 12));
    }

    calculateOverallScore(results) {
        const scores = [];
        
        if (results.technical?.score) scores.push(results.technical.score);
        
        if (results.onPage?.length > 0) {
            const avgOnPage = results.onPage.reduce((acc, p) => acc + p.score, 0) / results.onPage.length;
            scores.push(avgOnPage);
        }
        
        if (results.performance?.loadTime) {
            const perfScore = results.performance.loadTime < 1000 ? 100 : 
                            results.performance.loadTime < 2000 ? 80 :
                            results.performance.loadTime < 3000 ? 60 : 40;
            scores.push(perfScore);
        }

        return scores.length > 0 
            ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length)
            : 50;
    }

    async saveReport(auditId, report) {
        try {
            const reportsDir = path.join(__dirname, '../../reports');
            await fs.mkdir(reportsDir, { recursive: true });
            await fs.writeFile(
                path.join(reportsDir, `${auditId}.json`),
                JSON.stringify(report, null, 2)
            );
        } catch (error) {
            console.error('Error saving report:', error);
        }
    }

    static async getReport(auditId) {
        try {
            const reportPath = path.join(__dirname, '../../reports', `${auditId}.json`);
            const data = await fs.readFile(reportPath, 'utf8');
            return JSON.parse(data);
        } catch (error) {
            return null;
        }
    }
}

module.exports = AuditService;
