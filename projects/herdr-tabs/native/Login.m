// Per-user macOS login item. Launch only the sibling WebKit bundle, never
// a copy found by name or an unrelated instance of stable Herdr.
#import <AppKit/AppKit.h>

int main(void) {
    @autoreleasepool {
        NSURL *directory = NSBundle.mainBundle.bundleURL.URLByDeletingLastPathComponent;
        NSURL *url = [directory URLByAppendingPathComponent:@"Herdr WebKit.app"];
        NSString *identifier = @"local.herdr.webkit";
        if (![[NSBundle bundleWithURL:url].bundleIdentifier isEqual:identifier]) return 1;

        NSString *helper = [NSHomeDirectory() stringByAppendingPathComponent:
            @".local/share/herdr-webkit-lab/app/clay-data/company.py"];
        NSTask *start = [NSTask new];
        start.executableURL = [NSURL fileURLWithPath:@"/usr/bin/python3"];
        start.arguments = @[@"-I", @"-B", helper, @"start"];
        start.standardOutput = NSFileHandle.fileHandleWithNullDevice;
        if ([start launchAndReturnError:nil]) [start waitUntilExit];

        // The user may already have opened a window during login.
        if ([NSRunningApplication runningApplicationsWithBundleIdentifier:identifier].count) return 0;
        NSWorkspaceOpenConfiguration *options = NSWorkspaceOpenConfiguration.configuration;
        options.activates = NO;
        options.hides = YES;
        options.environment = @{@"HERDR_WEBKIT_LOGIN": @"1"};
        [NSWorkspace.sharedWorkspace openApplicationAtURL:url configuration:options
            completionHandler:^(NSRunningApplication *app, NSError *error) {
                exit(app && !error ? 0 : 1);
            }];
        [NSRunLoop.mainRunLoop run];
    }
    return 1;
}
