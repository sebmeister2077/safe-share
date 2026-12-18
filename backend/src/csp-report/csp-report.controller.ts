import { Body, Controller, HttpCode, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { CSP_REPORT_PATH } from 'src/constants/cspReport';
import { CspReportService } from './csp-report.service';

@Controller()
export class CspReportController {
    constructor(private readonly reports: CspReportService) {}

    // Always 204: callers learn nothing about filtering or rate limits.
    @Post(CSP_REPORT_PATH)
    @HttpCode(204)
    receive(@Req() req: Request, @Body() body: unknown): void {
        this.reports.receive(req.headers, req.socket.remoteAddress, body);
    }
}
