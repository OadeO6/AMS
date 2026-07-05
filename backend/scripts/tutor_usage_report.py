import asyncio
import argparse
from datetime import datetime, timedelta, timezone

from sqlalchemy import select, func, cast, Integer
from sqlalchemy.ext.asyncio import AsyncSession
import logging

logging.getLogger("sqlalchemy.engine").setLevel(logging.WARNING)

from app.core.database import AsyncSessionFactory
from app.models.tutor import GeminiUsageLog

async def generate_report(hours: int = None, days: int = None):
    """
    Generates a quota and usage report from GeminiUsageLog.
    """
    async with AsyncSessionFactory() as db:
        stmt = select(
            GeminiUsageLog.call_type,
            func.count(GeminiUsageLog.id).label("total_calls"),
            func.sum(cast(GeminiUsageLog.was_rate_limited, Integer)).label("rate_limited_calls"),
            func.sum(GeminiUsageLog.prompt_token_count).label("total_prompt_tokens"),
            func.sum(GeminiUsageLog.candidate_token_count).label("total_candidate_tokens")
        )
        
        now = datetime.now(timezone.utc)
        if hours:
            cutoff = now - timedelta(hours=hours)
            stmt = stmt.where(GeminiUsageLog.created_at >= cutoff)
            print(f"--- Gemini Usage Report (Last {hours} hours) ---")
        elif days:
            cutoff = now - timedelta(days=days)
            stmt = stmt.where(GeminiUsageLog.created_at >= cutoff)
            print(f"--- Gemini Usage Report (Last {days} days) ---")
        else:
            print("--- Gemini Usage Report (All Time) ---")
            
        stmt = stmt.group_by(GeminiUsageLog.call_type)
        
        result = await db.execute(stmt)
        rows = result.all()
        
        if not rows:
            print("\nNo usage data found for the specified period.")
            return
            
        print(f"\n{'Call Type':<15} | {'Total Calls':<12} | {'Rate Limited %':<15} | {'Prompt Tokens':<15} | {'Candidate Tokens':<18}")
        print("-" * 85)
        
        total_calls_all = 0
        total_prompt_all = 0
        total_candidate_all = 0
        total_rl_all = 0
        
        for row in rows:
            call_type = row.call_type
            total_calls = row.total_calls
            rl_calls = row.rate_limited_calls or 0
            p_tokens = row.total_prompt_tokens or 0
            c_tokens = row.total_candidate_tokens or 0
            
            rl_pct = (rl_calls / total_calls * 100) if total_calls > 0 else 0
            
            total_calls_all += total_calls
            total_prompt_all += p_tokens
            total_candidate_all += c_tokens
            total_rl_all += rl_calls
            
            print(f"{call_type:<15} | {total_calls:<12} | {rl_pct:>5.1f}% ({rl_calls:>3})   | {p_tokens:<15} | {c_tokens:<18}")
            
        print("-" * 85)
        
        total_rl_pct = (total_rl_all / total_calls_all * 100) if total_calls_all > 0 else 0
        print(f"{'TOTALS':<15} | {total_calls_all:<12} | {total_rl_pct:>5.1f}% ({total_rl_all:>3})   | {total_prompt_all:<15} | {total_candidate_all:<18}")

def main():
    parser = argparse.ArgumentParser(description="Gemini API Usage & Quota Report")
    parser.add_argument("--hours", type=int, help="Show usage for the last N hours")
    parser.add_argument("--days", type=int, help="Show usage for the last N days")
    
    args = parser.parse_args()
    
    asyncio.run(generate_report(hours=args.hours, days=args.days))

if __name__ == "__main__":
    main()
