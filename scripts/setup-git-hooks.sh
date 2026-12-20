#!/bin/bash

set -e

# Setup git hooks for automatic changelog updates and code quality checks

HOOKS_DIR="$(git rev-parse --git-path hooks)"
PRE_COMMIT_HOOK="$HOOKS_DIR/pre-commit"
POST_COMMIT_HOOK="$HOOKS_DIR/post-commit"

# Create hooks directory if it doesn't exist
mkdir -p "$HOOKS_DIR"

# Create pre-commit hook for linting and formatting
cat > "$PRE_COMMIT_HOOK" << 'EOF'
#!/bin/bash

exec npm run check:commit
EOF

chmod +x "$PRE_COMMIT_HOOK"

# Create post-commit hook
cat > "$POST_COMMIT_HOOK" << 'EOF'
#!/bin/bash

# Get the last commit message
COMMIT_MSG=$(git log -1 --pretty=%B)

# Check if commit message indicates a user-facing change
if echo "$COMMIT_MSG" | grep -qE "^(feat|fix|perf|security|ui):" || \
   echo "$COMMIT_MSG" | grep -qiE "(add|fix|improve|enhance|update).*(feature|bug|performance|ui|ux|user|interface)"; then
   
   echo ""
   echo "📝 This looks like a user-facing change!"
   echo "Would you like to update the changelog? (y/n)"
   read -r response
   
   if [[ "$response" == "y" || "$response" == "Y" ]]; then
      npm run changelog
      
       # Check if changelog was modified
       if git status --porcelain | grep -qE "CHANGELOG.md|changelog.json"; then
          echo ""
          echo "✅ Changelog updated! Don't forget to commit the changelog update:"
          echo "   git add CHANGELOG.md src/data/changelog.json"
          echo "   git commit -m 'docs: Update changelog'"
       fi
   else
      echo "⚠️  Remember to update the changelog before release!"
   fi
fi
EOF

# Make the hook executable
chmod +x "$POST_COMMIT_HOOK"

echo "✅ Git hooks installed successfully!"
echo ""
echo "Installed hooks:"
echo "  - pre-commit:  Runs npm run check:commit on staged files"
echo "  - post-commit: Prompts to update changelog for user-facing changes"
echo ""
echo "The pre-commit hook will catch formatting and linting issues"
echo "before they reach CI, saving you time and preventing failed builds."
echo ""
echo "To temporarily skip hooks, use: git commit --no-verify"
echo "To disable permanently: rm $PRE_COMMIT_HOOK $POST_COMMIT_HOOK"